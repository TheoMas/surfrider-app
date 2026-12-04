// Version terminal (défi « curl-moi ça ») : texte sur 80 colonnes, UTF-8, sans HTML, sans modèle d'IA.
// NPM envoie ici les requêtes dont le User-Agent commence par curl ou wget. L'API fait la même
// distinction de son côté (utile en local, sans NPM) mais seulement HORS de /api et /mcp : le healthcheck
// (wget /api/fiches/spots) et un jury qui teste l'API avec curl reçoivent bien du JSON.
//
// Les écrans lisent les mêmes fonctions que /api/fiches (db.js, sérialiseur public unique : appareil_id
// et client_uuid ne sortent jamais) et les conditions en cache, jamais Open-Meteo directement.
// Le rendu (texte, cadres, couleurs) est dans ecrans.js.
import express from "express";
import { z } from "zod";
import { ACTIVITES } from "../surf/surf-heuristiques.js";
import { SessionInput, erreurs, PSEUDO } from "../fiches/fiches.js";
import { isPublic, estTerminal, aLeRole } from "../commun/guard.js";
import * as E from "./ecrans.js";
import { lireDocument, DocumentRefuse } from "../documents/documents.js";

export { LARGEUR, sansAnsi } from "./ecrans.js";

/** Le client est-il un terminal ? (User-Agent curl ou wget) — défini dans guard.js, partagé avec fiches.js. */
export { estTerminal };

/** Chemins qui ne sont jamais des écrans texte : l'API reste en JSON pour tout le monde. */
export const horsTerminal = (p) => /^\/(api|mcp)(\/|$)/.test(p);

// Nom affiché (plan technique) : réglable sans toucher au code.
const NOM = () => process.env.SURF_APP_NOM || "Surfrider App";

/**
 * Adresse du site dans les exemples et le lien web d'une fiche. En public, celle du site (curl et le web
 * partagent le domaine, NPM aiguille sur le User-Agent) : jamais l'en-tête Host, que n'importe qui choisit.
 * En local, l'adresse de la requête (localhost:3000…).
 */
export function site(req) {
  if (isPublic()) return (process.env.SURF_WEB_URL || "https://surfrider-app.nirox-server.com").replace(/\/+$/, "");
  const host = /^[A-Za-z0-9.-]+(:\d+)?$/.test(req.get("host") || "") ? req.get("host") : "localhost";
  return `${req.protocol}://${host}`;
}

let dbExemples = null; // posé par terminalRouter : exemples réels (une session qui existe) dans l'aide
const ctx = (req) => {
  const derniere = dbExemples?.listSessions({ limit: 1 })[0];
  return E.contexte({ plain: "plain" in req.query, site: site(req), ex: { spot: "anglet-les-cavaliers", session: derniere?.id.slice(0, 8) } });
};
const MAX_CARACTERES = 60_000;

// ───────────────────────── POST /sessions (curl -d) ─────────────────────────

const ouiNon = z.enum(["oui", "non"], { error: "oui ou non" }).transform((v) => v === "oui");

/** Champs acceptés par curl. strict() : tout autre champ est refusé, et aucun champ de santé n'existe ici. */
export const CurlSessionInput = z.object({
  spot: z.string({ error: "obligatoire (identifiant, voir /spots)" }).trim().min(1, "obligatoire").max(80),
  duree: z.string({ error: "obligatoire, en minutes (1 à 600)" }).trim()
    .regex(/^\d{1,4}$/, "un nombre entier de minutes")
    .transform(Number)
    .pipe(z.number().int().min(1, "1 minute au moins").max(600, "600 minutes au plus")),
  date: z.string().trim().optional(),
  discipline: z.enum(ACTIVITES, { error: `une de : ${ACTIVITES.join(", ")}` }).optional(),
  eau: z.enum(["claire", "trouble"], { error: "claire ou trouble" }).optional(),
  dechets: ouiNon.optional(),
  odeur: ouiNon.optional(),
  mousse: ouiNon.optional(),
  pseudo: PSEUDO.optional(), // même règle que le web et le MCP
}).strict();

const SANTE = /sympt|otite|gastro|irrit|malad|sant[eé]|diarrh|vomi|fi[eè]vre|douleur|consent/i;
const aujourdhui = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }); // AAAA-MM-JJ

/** Corps de curl -d (texte urlencodé) ou JSON → { champs } ou { erreur, details }. Un champ répété est refusé. */
export function lireCorps(body) {
  let entrees;
  if (typeof body === "string") entrees = [...new URLSearchParams(body.trim())];
  else if (body && typeof body === "object" && !Array.isArray(body)) entrees = Object.entries(body).map(([k, v]) => [k, typeof v === "string" ? v : String(v)]);
  else entrees = [];
  if (!entrees.length) return { erreur: "Rien reçu : ajoutez les champs avec -d." };
  const champs = {}, details = [];
  const connus = new Set(E.CHAMPS.map(([k]) => k));
  for (const [k, v] of entrees) {
    if (SANTE.test(k)) return { erreur: "Pas de symptômes par curl.", details: ["Ils demandent un consentement explicite (RGPD) : déclarez-les sur le site web."] };
    if (!connus.has(k)) details.push(`champ inconnu : « ${k.slice(0, 40)} »`);
    else if (k in champs) details.push(`champ répété : « ${k} »`);
    else champs[k] = v;
  }
  if (details.length) return { erreur: "Fiche refusée.", details: [...details, `champs acceptés : ${[...connus].join(", ")}`] };
  return { champs };
}

/** Champs curl validés → fiche au format de l'API (même validation zod que le web). */
export function versFiche(d) {
  const pollution = {};
  if (d.eau !== undefined) pollution.eau_trouble = d.eau === "trouble";
  if (d.dechets !== undefined) pollution.dechets = d.dechets;
  if (d.odeur !== undefined) pollution.odeur = d.odeur;
  if (d.mousse !== undefined) pollution.mousse_ou_irisation = d.mousse;
  return {
    spot_id: d.spot,
    date: d.date || aujourdhui(),
    duree_min: d.duree,
    ...(d.discipline && { discipline: d.discipline }),
    ...(d.pseudo && { pseudo: d.pseudo }),
    ...(Object.keys(pollution).length && { pollution }),
  };
}

// ───────────────────────── Routeur ─────────────────────────

/**
 * Routeur des écrans texte. À monter AVANT express.static : sinon curl / recevrait la page de démo HTML.
 * limiteGenerale : SURF_RATE_LIGHT, partagée avec /api. enregistrer : SURF_RATE_FICHES, la même
 * instance que POST /api/fiches/sessions (un seul compteur par IP réelle, X-Forwarded-For via trust proxy).
 */
export function terminalRouter(db, { limiteGenerale, enregistrer, limiteAnalyse, analyser }) {
  dbExemples = db;
  const r = express.Router();
  r.use((req, res, next) => {
    if (!estTerminal(req) || horsTerminal(req.path)) return next("router");
    req.ecranTexte = true; // les refus des limites (guard.js) partent en texte
    res.set("Content-Type", "text/plain; charset=utf-8");
    limiteGenerale(req, res, next);
  });

  const envoyer = (res, texte, status = 200) => res.status(status).send(texte.endsWith("\n") ? texte : `${texte}\n`);
  const spotInconnu = (req, res, id, status) => {
    const c = ctx(req);
    envoyer(res, E.erreur(c, `Spot inconnu : ${E.coupe(E.nettoyer(id) || "(vide)", 50).trimEnd()}`, [],
      [...E.listeSpots(c, db.listSpots().map((s) => s.id)), "", "  " + c.c("dim", "Détail : /spots/<id> · Liste complète : /spots")]), status);
  };

  r.get("/", (req, res) => envoyer(res, E.accueil(ctx(req), NOM())));
  r.get("/aide", (req, res) => envoyer(res, E.aide(ctx(req), NOM())));
  r.get("/spots", (req, res) => envoyer(res, E.ecranSpots(ctx(req), db.listSpots())));
  r.get("/spots/:id", (req, res) => {
    const spot = db.getSpot(req.params.id);
    return spot ? envoyer(res, E.ecranSpot(ctx(req), spot)) : spotInconnu(req, res, req.params.id, 404);
  });
  r.get("/stats", (req, res) => envoyer(res, E.ecranStats(ctx(req), db.stats())));
  r.get("/sessions", (req, res) => envoyer(res, E.ecranSessions(ctx(req), db.listSessions({ limit: 10 }))));
  const uneSession = (req, res) => {
    const s = db.trouverSession(req.params.id);
    if (s) return envoyer(res, E.ecranSession(ctx(req), s, { urlWeb: `${site(req)}/sessions/${s.id}` }));
    envoyer(res, E.erreur(ctx(req), "Fiche introuvable.", [
      "Donnez l'identifiant complet ou ses 8 premiers caractères (sans ambiguïté).",
      "Les identifiants sont dans /sessions.",
    ]), 404);
  };
  r.get("/session/:id", uneSession);
  r.get("/sessions/:id", uneSession); // même adresse que la page web : un copier-coller marche aussi

  r.post("/sessions", enregistrer, (req, res) => {
    const c = ctx(req);
    const exemple = [
      `  ${c.c("gras", "Exemple")}`,
      `  ${c.c("cyan", `curl ${c.site}/sessions \\`)}`,
      `  ${c.c("cyan", '  -d "spot=anglet-les-cavaliers&duree=90&eau=trouble&dechets=oui"')}`,
      "",
      ...E.champs(c),
    ];
    const lu = lireCorps(req.body);
    if (lu.erreur) return envoyer(res, E.erreur(c, lu.erreur, lu.details, exemple), 400);
    const v = CurlSessionInput.safeParse(lu.champs);
    if (!v.success) return envoyer(res, E.erreur(c, "Fiche refusée.", erreurs(v.error), exemple), 400);
    if (!db.spotExiste(v.data.spot)) return spotInconnu(req, res, v.data.spot, 400);
    const f = SessionInput.safeParse(versFiche(v.data));
    if (!f.success) return envoyer(res, E.erreur(c, "Fiche refusée.", erreurs(f.error), exemple), 400);
    const { source, ...fiche } = f.data;
    const { session } = db.createSession(fiche, { source: "curl", statut: "non_verifiee" });
    envoyer(res, [
      "",
      `  ${c.c("vert", "✓ Session enregistrée, merci !")} ${c.c("dim", "Non vérifiée jusqu'à relecture par l'équipe.")}`,
      E.ecranSession(c, session, { titre: "Votre fiche", urlWeb: `${c.site}/sessions/${session.id}` }),
    ].join("\n"), 201);
  });

  r.get("/vague", async (req, res) => {
    const c = ctx(req);
    res.set("X-Accel-Buffering", "no"); // sinon NPM (nginx) retient le flux et tout arrive d'un coup
    if (c.plain) return envoyer(res, ["", ...E.imageVague(0, c), "", "  Surfrider App · /aide", ""].join("\n"));
    res.write(`\n${E.imageVague(0, c).join("\n")}\n`);
    for (let i = 1; i < E.VAGUE_IMAGES && !res.destroyed; i++) {
      await new Promise((ok) => setTimeout(ok, E.VAGUE_PAS_MS));
      // Remonter de la hauteur de la vague, puis redessiner par-dessus.
      res.write(`\x1b[${E.VAGUE_HAUTEUR}A${E.imageVague(i, c).join("\n")}\n`);
    }
    if (!res.destroyed) res.end(`\n  ${c.c("gras", "Surfrider App")} ${c.c("dim", "· curl /aide pour la suite")}\n\n`);
  });

  // Vérification d'un document : curl -F fichier=@rapport.pdf -H "Authorization: Bearer <jeton>" …/verifier.
  // Réservée à l'équipe (jeton personnel, ou jeton maître X-Surf-Admin) ; hors mode public, tout passe.
  // Progression des agents au fil de l'eau, puis le verdict. Le fichier reste en mémoire ; même pipeline et
  // même limite que le site.
  r.get("/verifier", (req, res) => envoyer(res, E.aideVerifier(ctx(req))));
  const equipe = (req, res, next) => {
    if (!isPublic() || aLeRole(req, "equipe")) return next();
    const c = ctx(req);
    envoyer(res, E.erreur(c, "Réservé à l'équipe : créez un jeton personnel depuis votre compte sur le site.", [], E.aideVerifier(c).split("\n")), req.compte ? 403 : 401);
  };
  if (limiteAnalyse && analyser) r.post("/verifier", equipe, limiteAnalyse, async (req, res) => {
    const c = ctx(req);
    let doc;
    try {
      doc = await lireDocument(req, { maxCaracteres: MAX_CARACTERES });
    } catch (e) {
      if (!(e instanceof DocumentRefuse)) throw e;
      return envoyer(res, E.erreur(c, e.message, [], E.aideVerifier(c).split("\n")), e.status);
    }
    const ctrl = new AbortController();
    res.on("close", () => { if (!res.writableFinished) ctrl.abort(); });
    res.set("X-Accel-Buffering", "no");
    res.status(200).write(E.enteteVerification(c, { ...doc, limite: MAX_CARACTERES }));
    try {
      const report = await analyser(doc.texte, {
        signal: ctrl.signal,
        onEvent: (e) => { if (e.type === "agent_done" && !res.destroyed) res.write(E.ligneAgent(c, e)); },
      });
      if (!res.destroyed) res.end(E.ecranVerdict(c, report));
    } catch (e) {
      console.error("[surf-api] /verifier :", e);
      if (!res.destroyed) res.end(E.erreur(c, "La vérification a échoué. Réessayez dans un instant.", []));
    }
  });

  // Toute autre route (ou méthode) : l'aide, avec un message clair.
  r.use((req, res) => envoyer(res, E.aide(ctx(req), NOM(), { inconnu: `${req.method === "GET" ? "" : `${req.method} `}${req.path}` }), 404));
  return r;
}
