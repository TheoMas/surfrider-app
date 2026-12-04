// Documents envoyés pour vérification (.txt, .md, .pdf, .docx), par le web (glisser-déposer) ou par
// curl -F fichier=@rapport.pdf. Tout reste en mémoire : le fichier n'est jamais écrit sur disque ni conservé,
// seul le texte extrait part au pipeline d'analyse existant.
//   type vérifié deux fois : extension ET signature (%PDF-, archive ZIP de Word, texte UTF-8 sans octet nul) ;
//   10 Mo au plus ; un seul fichier, champ « fichier ».
import busboy from "busboy";

export const TAILLE_MAX = 10 * 1024 * 1024;
export const FORMATS = { ".txt": "texte", ".md": "texte", ".pdf": "pdf", ".docx": "docx" };

/** Refus lisible (statut HTTP + message pour l'utilisateur). */
export class DocumentRefuse extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const extension = (nom) => (/\.[a-z0-9]+$/i.exec(nom ?? "")?.[0] ?? "").toLowerCase();
const commencePar = (buf, sig) => buf.length >= sig.length && buf.subarray(0, sig.length).equals(Buffer.from(sig, "latin1"));

/** Type réel du fichier : l'extension annonce, la signature confirme. */
export function typeDocument(nom, buf) {
  const ext = extension(nom);
  const format = FORMATS[ext];
  if (!format) throw new DocumentRefuse(415, `Format non pris en charge (${ext || "sans extension"}) : .txt, .md, .pdf ou .docx.`);
  if (!buf.length) throw new DocumentRefuse(400, "Le fichier est vide.");
  const ok =
    format === "pdf" ? commencePar(buf, "%PDF-")
    : format === "docx" ? commencePar(buf, "PK\x03\x04") && buf.includes("word/")
    : !buf.includes(0); // texte : pas d'octet nul (un binaire renommé en .txt est refusé)
  if (!ok) throw new DocumentRefuse(415, `Le contenu ne correspond pas à l'extension ${ext} : fichier refusé.`);
  return format;
}

/** Texte d'un document en mémoire. */
export async function extraireTexte(nom, buf) {
  const format = typeDocument(nom, buf);
  try {
    if (format === "texte") return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(buf);
    if (format === "pdf") {
      const { extractText, getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(buf));
      const { text } = await extractText(pdf, { mergePages: true });
      return text;
    }
    const mammoth = (await import("mammoth")).default;
    return (await mammoth.extractRawText({ buffer: buf })).value;
  } catch (e) {
    if (e instanceof DocumentRefuse) throw e;
    throw new DocumentRefuse(422, format === "texte"
      ? "Le texte n'est pas en UTF-8 : enregistrez-le en UTF-8 et réessayez."
      : `Impossible de lire ce ${format === "pdf" ? "PDF" : "document Word"} (protégé ou abîmé ?).`);
  }
}

/** Lit l'envoi multipart (un seul fichier, champ « fichier ») en mémoire. */
export function lireEnvoi(req, { max = TAILLE_MAX } = {}) {
  return new Promise((ok, ko) => {
    if (!/^multipart\/form-data/i.test(req.get("content-type") || ""))
      return ko(new DocumentRefuse(400, "Envoie le document en multipart, champ « fichier » (curl -F fichier=@rapport.pdf)."));
    let bb;
    try {
      bb = busboy({ headers: req.headers, limits: { files: 1, fileSize: max, fields: 5, parts: 6 } });
    } catch {
      return ko(new DocumentRefuse(400, "Envoi multipart illisible."));
    }
    let fichier = null, erreur = null;
    bb.on("file", (champ, flux, info) => {
      if (champ !== "fichier") { flux.resume(); erreur ??= new DocumentRefuse(400, `Champ « ${String(champ).slice(0, 30)} » inconnu : le fichier va dans « fichier ».`); return; }
      const morceaux = [];
      flux.on("data", (d) => morceaux.push(d));
      flux.on("limit", () => { erreur = new DocumentRefuse(413, `Fichier trop lourd : ${Math.round(max / 1024 / 1024)} Mo au plus.`); });
      flux.on("end", () => { if (!erreur) fichier = { nom: info.filename || "", buf: Buffer.concat(morceaux) }; });
    });
    bb.on("filesLimit", () => { erreur ??= new DocumentRefuse(400, "Un seul fichier à la fois."); });
    bb.on("error", () => ko(new DocumentRefuse(400, "Envoi multipart illisible.")));
    bb.on("close", () => (erreur ? ko(erreur) : fichier ? ok(fichier) : ko(new DocumentRefuse(400, "Aucun fichier reçu dans le champ « fichier »."))));
    req.pipe(bb);
  });
}

/**
 * Envoi → { nom, format, texte, caracteres, tronque }. Le texte est coupé à maxCaracteres (le pipeline a
 * sa propre limite) plutôt que refusé : un long rapport reste vérifiable sur son début.
 */
export async function lireDocument(req, { maxCaracteres = 60_000 } = {}) {
  const { nom, buf } = await lireEnvoi(req);
  const brut = (await extraireTexte(nom, buf)).replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!brut) throw new DocumentRefuse(422, "Aucun texte trouvé dans ce document (PDF scanné en image ?).");
  const tronque = brut.length > maxCaracteres;
  return { nom: nom.replace(/[^\p{L}\p{N} ._()-]/gu, "_").slice(0, 80), format: FORMATS[extension(nom)], texte: tronque ? brut.slice(0, maxCaracteres) : brut, caracteres: brut.length, tronque };
}
