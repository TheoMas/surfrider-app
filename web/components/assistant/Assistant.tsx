"use client";
// Assistant de rédaction : un document (.txt, .md ou texte collé), puis un échange avec DocAgent
// (POST /api/ia/chat). L'assistant répond et PROPOSE des modifications en avant/après ; rien ne
// s'applique sans un clic sur « Accepter ». Le document final s'exporte. Tout reste dans le navigateur :
// le serveur ne garde ni le document ni l'échange.
import { useRef, useState } from "react";
import { api } from "@/lib/api/navigateur";
import { useCompte } from "@/lib/api/compte";
import type { Modification, ReponseChat } from "@/lib/api/types";
import { ErreurIa, lireErreur, useAttente } from "@/components/verifier/ErreurIa";

const MAX_DOCUMENT = 60_000;
const MAX_DEMANDE = 2000;
const MAX_FICHIER = 1_000_000; // 1 Mo : bien plus que 60 000 caractères de texte

const DEMANDES_CIBLEES = [
  { id: "corriger", libelle: "Corriger", demande: "Corrige les fautes d'orthographe, de grammaire et de typographie, sans changer le style." },
  { id: "resumer", libelle: "Résumer", demande: "Résume ce document en cinq lignes au plus." },
  { id: "simplifier", libelle: "Simplifier", demande: "Simplifie les phrases longues ou compliquées, sans changer le sens." },
] as const;

type EtatModif = "proposee" | "acceptee" | "refusee" | "perimee";
type Message =
  | { id: number; role: "utilisateur"; texte: string }
  | { id: number; role: "assistant"; texte: string; modifications: Array<Modification & { etat: EtatModif }>; ecartees: number; degrade: boolean };

/** Remplace « avant » s'il est présent une seule fois (sinon on ne sait pas quel passage viser). */
function appliquer(doc: string, m: Modification): string | null {
  const i = doc.indexOf(m.avant);
  if (i === -1 || doc.indexOf(m.avant, i + 1) !== -1) return null;
  return doc.slice(0, i) + m.apres + doc.slice(i + m.avant.length);
}

export function Assistant() {
  const [document, setDocument] = useState<string | null>(null);
  const [nom, setNom] = useState("document.md");

  if (document === null)
    return <Import onPret={(texte, n) => { setDocument(texte); setNom(n); }} />;
  return <Atelier document={document} setDocument={setDocument} nom={nom} onNouveau={() => setDocument(null)} />;
}

// ───────────────────────── 1. Le document ─────────────────────────
function Import({ onPret }: { onPret: (texte: string, nom: string) => void }) {
  const [texte, setTexte] = useState("");
  const [nom, setNom] = useState<string | null>(null);
  const [erreur, setErreur] = useState<{ champ: "fichier" | "texte"; message: string } | null>(null);

  async function lireFichier(f: File | undefined) {
    setErreur(null);
    if (!f) return;
    const ext = f.name.toLowerCase().split(".").pop();
    if (ext === "pdf" || ext === "docx")
      return setErreur({ champ: "fichier", message: "Les PDF et DOCX se vérifient sur la page « Vérifier un document ». Ici : .txt ou .md." });
    if (ext !== "txt" && ext !== "md") return setErreur({ champ: "fichier", message: "Format non pris en charge : choisissez un fichier .txt ou .md." });
    if (f.size > MAX_FICHIER) return setErreur({ champ: "fichier", message: "Fichier trop lourd (1 Mo au plus)." });
    const contenu = await f.text();
    setTexte(contenu);
    setNom(f.name);
  }

  function commencer(e: React.FormEvent) {
    e.preventDefault();
    const t = texte.replace(/\r\n/g, "\n");
    if (!t.trim()) return setErreur({ champ: "texte", message: "Importez un fichier ou collez votre texte." });
    if (t.length > MAX_DOCUMENT) return setErreur({ champ: "texte", message: `Document trop long : ${t.length.toLocaleString("fr-FR")} caractères, ${MAX_DOCUMENT.toLocaleString("fr-FR")} au plus.` });
    onPret(t, nom ?? "document.md");
  }

  return (
    <form noValidate onSubmit={commencer} className="space-y-s4">
      <div className="space-y-s2">
        <label htmlFor="fichier" className="sf-h3 block">Importez un fichier</label>
        <p id="aide-fichier" className="sf-small text-texte-doux">Fichier .txt ou .md. Il est lu dans votre navigateur.</p>
        <input
          id="fichier" type="file" accept=".txt,.md,text/plain,text/markdown" aria-describedby={`aide-fichier${erreur?.champ === "fichier" ? " fichier-erreur" : ""}`}
          aria-invalid={erreur?.champ === "fichier"} onChange={(e) => lireFichier(e.target.files?.[0])}
          className="block w-full min-h-11 rounded-btn border-2 border-dashed border-bordure bg-surface p-s2 sf-small file:mr-s2 file:min-h-11 file:cursor-pointer file:rounded-btn file:border-0 file:bg-mist file:px-s3 file:font-bold file:text-texte aria-[invalid=true]:border-erreur"
        />
        {erreur?.champ === "fichier" && <p id="fichier-erreur" className="sf-micro font-bold text-erreur">{erreur.message}</p>}
        {nom && <p className="sf-micro">Fichier lu : <strong>{nom}</strong></p>}
      </div>

      <div className="space-y-s2">
        <label htmlFor="document" className="sf-h3 block">Ou collez votre texte</label>
        <textarea
          id="document" rows={10} value={texte} onChange={(e) => { setTexte(e.target.value); if (erreur?.champ === "texte") setErreur(null); }}
          aria-invalid={erreur?.champ === "texte"} aria-describedby={erreur?.champ === "texte" ? "document-erreur" : undefined}
          className="w-full rounded-btn border-2 border-bordure bg-surface p-s2 focus:border-blue aria-[invalid=true]:border-erreur"
        />
        <div className="flex flex-wrap justify-between gap-s2">
          {erreur?.champ === "texte" ? <p id="document-erreur" className="sf-micro font-bold text-erreur">{erreur.message}</p> : <span />}
          <p className={`sf-micro tabular-nums ${texte.length > MAX_DOCUMENT ? "font-bold text-erreur" : "text-texte-doux"}`}>{texte.length.toLocaleString("fr-FR")} / {MAX_DOCUMENT.toLocaleString("fr-FR")}</p>
        </div>
      </div>

      <button type="submit" className="sf-btn sf-btn--a11y">Ouvrir le document</button>
      <LienDocagent />
    </form>
  );
}

// Vérification de documents (DocAgent) : réservée à l'équipe et à l'admin, le lien n'est montré qu'à eux.
function LienDocagent() {
  const { compte } = useCompte();
  if (compte?.role !== "equipe" && compte?.role !== "admin") return null;
  return (
    <p className="sf-small text-texte-doux">
      Un PDF ou un DOCX à vérifier ? <a href="/admin/documents">Vérifier un document</a> (analyse complète : fautes, cohérence, structure, fiabilité).
    </p>
  );
}

// ───────────────────────── 2. L'échange ─────────────────────────
function Atelier({ document, setDocument, nom, onNouveau }: { document: string; setDocument: (d: string) => void; nom: string; onNouveau: () => void }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [demande, setDemande] = useState("");
  const [erreurDemande, setErreurDemande] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<{ message: string; jusqua: number | null } | null>(null);
  const [historique, setHistorique] = useState<string[]>([]); // versions précédentes, pour annuler
  const reste = useAttente(erreur?.jusqua ?? null);
  const compteur = useRef(0);
  const ctrl = useRef<AbortController | null>(null);

  async function envoyer(texte: string) {
    const d = texte.trim();
    if (!d) return setErreurDemande("Écrivez votre demande, ou choisissez une demande ciblée.");
    if (d.length > MAX_DEMANDE) return setErreurDemande(`Demande trop longue (${MAX_DEMANDE} caractères au plus).`);
    setErreurDemande(null);
    setErreur(null);
    setOccupe(true);
    const precedents = messages.slice(-20).map((m) => ({ role: m.role, texte: m.texte.slice(0, 4000) }));
    setMessages((ms) => [...ms, { id: ++compteur.current, role: "utilisateur", texte: d }]);
    setDemande("");
    ctrl.current = new AbortController();
    try {
      const r: ReponseChat = await api.chat({ document, demande: d, historique: precedents.length ? precedents : undefined }, ctrl.current.signal);
      setMessages((ms) => [
        ...ms,
        {
          id: ++compteur.current, role: "assistant", texte: r.reponse, ecartees: r.ecartees ?? 0, degrade: r.run?.mode === "dégradé",
          modifications: (r.modifications ?? []).map((m) => ({ ...m, etat: "proposee" as const })),
        },
      ]);
    } catch (e) {
      if (!ctrl.current?.signal.aborted) setErreur(lireErreur(e));
      setDemande(d); // la demande n'est pas perdue
      setMessages((ms) => ms.slice(0, -1));
    } finally {
      setOccupe(false);
      ctrl.current = null;
    }
  }

  function decider(msgId: number, index: number, accepter: boolean) {
    const msg = messages.find((m) => m.id === msgId);
    if (!msg || msg.role !== "assistant") return;
    const m = msg.modifications[index];
    let etat: EtatModif = "refusee";
    if (accepter) {
      const nouveau = appliquer(document, m);
      if (nouveau === null) etat = "perimee";
      else {
        setHistorique((h) => [...h.slice(-49), document]);
        setDocument(nouveau);
        etat = "acceptee";
      }
    }
    setMessages((ms) => ms.map((x) => (x.id === msgId && x.role === "assistant" ? { ...x, modifications: x.modifications.map((y, i) => (i === index ? { ...y, etat } : y)) } : x)));
  }

  function annuler() {
    const precedent = historique.at(-1);
    if (precedent === undefined) return;
    setDocument(precedent);
    setHistorique((h) => h.slice(0, -1));
  }

  function exporter() {
    const markdown = /\.md$/i.test(nom);
    const url = URL.createObjectURL(new Blob([document], { type: `${markdown ? "text/markdown" : "text/plain"};charset=utf-8` }));
    const base = nom.replace(/\.(md|txt)$/i, "");
    const a = Object.assign(window.document.createElement("a"), { href: url, download: `${base}-revu.${markdown ? "md" : "txt"}` });
    a.click();
    URL.revokeObjectURL(url);
  }

  const bloque = occupe || reste > 0;
  return (
    <div className="grid gap-s5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section aria-labelledby="doc" className="space-y-s2 lg:sticky lg:top-s3 lg:self-start">
        <div className="flex flex-wrap items-center justify-between gap-s2">
          <h2 id="doc" className="sf-h3">Votre document</h2>
          <p className="sf-micro text-texte-doux">{nom} · {document.length.toLocaleString("fr-FR")} caractères</p>
        </div>
        <label htmlFor="texte-doc" className="sr-only">Texte du document (modifiable)</label>
        <textarea
          id="texte-doc" value={document} onChange={(e) => setDocument(e.target.value)} rows={18} maxLength={MAX_DOCUMENT}
          className="w-full rounded-btn border-2 border-bordure bg-surface p-s2 sf-small focus:border-blue"
        />
        <div className="flex flex-wrap gap-s2">
          <button type="button" onClick={exporter} className="sf-btn sf-btn--ghost">Télécharger le document</button>
          <button type="button" onClick={annuler} disabled={!historique.length} className="sf-btn sf-btn--ghost">Annuler la dernière modification</button>
          <button type="button" onClick={onNouveau} className="min-h-11 px-s2 sf-small underline">Changer de document</button>
        </div>
        <LienDocagent />
      </section>

      <section aria-labelledby="echange" className="space-y-s3">
        <h2 id="echange" className="sf-h3">Demandez à l&apos;assistant</h2>
        <div className="flex flex-wrap gap-s2" role="group" aria-label="Demandes ciblées">
          {DEMANDES_CIBLEES.map((d) => (
            <button key={d.id} type="button" disabled={bloque} onClick={() => envoyer(d.demande)}
              className="sf-pill min-h-11 border-2 border-bordure bg-surface px-s3 sf-small font-bold text-texte transition-colors hover:border-blue active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55">
              {d.libelle}
            </button>
          ))}
        </div>

        <ol className="space-y-s3" aria-live="polite">
          {messages.map((m) => (m.role === "utilisateur" ? (
            <li key={m.id} className="ml-s5 rounded-btn bg-blue p-s2 sf-small text-white">{m.texte}</li>
          ) : (
            <li key={m.id} className="space-y-s2 rounded-btn bg-mist p-s3">
              <p className="sf-small whitespace-pre-wrap">{m.texte}</p>
              {m.degrade && <p className="sf-micro font-bold">Modèle indisponible : seules les corrections automatiques sûres sont proposées.</p>}
              {m.modifications.length > 0 && (
                <ul className="space-y-s2">
                  {m.modifications.map((x, i) => <CarteModif key={i} m={x} onDecider={(ok) => decider(m.id, i, ok)} />)}
                </ul>
              )}
              {m.ecartees > 0 && (
                <p className="sf-micro text-texte-doux">
                  {m.ecartees} proposition{m.ecartees > 1 ? "s écartées" : " écartée"} : le passage visé n&apos;existe pas tel quel dans le document.
                </p>
              )}
            </li>
          )))}
          {occupe && <li className="h-20 animate-pulse rounded-btn bg-mist motion-reduce:animate-none" role="status" aria-label="L'assistant rédige sa réponse" />}
        </ol>

        {erreur && <ErreurIa message={erreur.message} reste={reste} />}

        <form noValidate className="space-y-s2" onSubmit={(e) => { e.preventDefault(); envoyer(demande); }}>
          <label htmlFor="demande" className="sf-caption block">Votre demande</label>
          <textarea
            id="demande" rows={3} value={demande} maxLength={MAX_DEMANDE}
            onChange={(e) => { setDemande(e.target.value); if (erreurDemande) setErreurDemande(null); }}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (!bloque) envoyer(demande); } }}
            placeholder="Raccourcissez l'introduction, reformulez le deuxième paragraphe…"
            aria-invalid={!!erreurDemande} aria-describedby={erreurDemande ? "demande-erreur" : undefined}
            className="w-full rounded-btn border-2 border-bordure bg-surface p-s2 focus:border-blue aria-[invalid=true]:border-erreur"
          />
          {erreurDemande && <p id="demande-erreur" className="sf-micro font-bold text-erreur">{erreurDemande}</p>}
          <div className="flex flex-wrap items-center gap-s3">
            <button type="submit" disabled={bloque} className="sf-btn sf-btn--a11y">{occupe ? "Réponse en cours…" : "Envoyer"}</button>
            {occupe && <button type="button" className="sf-btn sf-btn--ghost" onClick={() => ctrl.current?.abort()}>Annuler</button>}
          </div>
          <p className="sf-micro text-texte-doux">Les modifications proposées ne s&apos;appliquent que si vous les acceptez.</p>
        </form>
      </section>
    </div>
  );
}

function CarteModif({ m, onDecider }: { m: Modification & { etat: EtatModif }; onDecider: (accepter: boolean) => void }) {
  const fin = { acceptee: "Acceptée", refusee: "Refusée", perimee: "Ne s'applique plus : ce passage a changé dans le document." } as const;
  return (
    <li className={`space-y-s2 rounded-btn border-2 border-bordure bg-surface p-s2 ${m.etat === "refusee" || m.etat === "perimee" ? "opacity-70" : ""}`}>
      {m.raison && <p className="sf-micro font-bold">{m.raison}</p>}
      <div className="grid gap-s2 sm:grid-cols-2">
        <div>
          <p className="sf-micro uppercase text-texte-doux">Avant</p>
          <p className="whitespace-pre-wrap rounded-btn bg-[color-mix(in_srgb,var(--sf-bad)_10%,transparent)] p-s2 sf-small line-through decoration-erreur/60">{m.avant}</p>
        </div>
        <div>
          <p className="sf-micro uppercase text-texte-doux">Après</p>
          <p className="whitespace-pre-wrap rounded-btn bg-[color-mix(in_srgb,var(--sf-ok)_12%,transparent)] p-s2 sf-small">{m.apres || <em>(supprimé)</em>}</p>
        </div>
      </div>
      {m.etat === "proposee" ? (
        <div className="flex flex-wrap gap-s2">
          <button type="button" onClick={() => onDecider(true)} className="sf-btn sf-btn--ghost">Accepter</button>
          <button type="button" onClick={() => onDecider(false)} className="min-h-11 px-s2 sf-small underline">Refuser</button>
        </div>
      ) : (
        <p role="status" className="sf-micro font-bold">{fin[m.etat]}</p>
      )}
    </li>
  );
}
