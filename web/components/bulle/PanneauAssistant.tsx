"use client";
// Panneau de l'assistant du site (chargé au premier clic sur la bulle). Conversation → POST /api/ia/agent :
// les modèles locaux de l'équipe choisissent les outils du site (ceux du serveur MCP) et répondent.
// Rien n'est enregistré par l'assistant : une fiche préparée s'affiche en carte, et c'est l'utilisateur qui
// l'envoie, par le même chemin que la saisie (identifiant de l'appareil, file hors ligne, sans doublon).
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, ErreurApi } from "@/lib/api/navigateur";
import type { CarteAgent, MessageAgent, NouvelleSession } from "@/lib/api/types";
import { identifiantAppareil } from "@/lib/appareil";
import { envoyerOuMettreEnFile } from "@/lib/file-envoi";
import { aujourdhui, dateLongue, duree, POLLUTIONS } from "@/lib/format";
import { T } from "@/components/i18n/T";
import { LireAVoixHaute } from "@/components/voix/LireAVoixHaute";
import { dateLongueEn, libelleL, type Cle } from "@/lib/i18n";
import { useLangue, useT } from "@/lib/i18n/client";

/** Fiche que la saisie reprend (« Modifier dans le formulaire »), le temps d'un changement de page. */
export const CLE_FICHE_ASSISTANT = "sf-fiche-assistant";
/** Texte vérifié et résultat, que la page Info ou intox affiche (« Le détail dans Info ou intox »). */
export const CLE_VERIFIER_ASSISTANT = "sf-verifier-assistant";
const CLE_CONVERSATION = "sf-assistant-conversation";

type Tour = MessageAgent & { cartes?: CarteAgent[] };

const enLigne = (rappel: () => void) => {
  window.addEventListener("online", rappel);
  window.addEventListener("offline", rappel);
  return () => { window.removeEventListener("online", rappel); window.removeEventListener("offline", rappel); };
};

function lireConversation(): Tour[] {
  try { return JSON.parse(sessionStorage.getItem(CLE_CONVERSATION) ?? "[]"); } catch { return []; }
}

export default function PanneauAssistant({ ouvert, fermer }: { ouvert: boolean; fermer: () => void }) {
  const [tours, setTours] = useState<Tour[]>(lireConversation); // composant client chargé au clic : sessionStorage existe
  const [saisie, setSaisie] = useState("");
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const enCours = useRef<AbortController | null>(null);
  const champ = useRef<HTMLTextAreaElement>(null);
  const fin = useRef<HTMLDivElement>(null);
  const enReseau = useSyncExternalStore(enLigne, () => navigator.onLine, () => true);
  const langue = useLangue();
  const t = useT();

  // Conversation gardée le temps de l'onglet : elle survit à un rechargement, jamais au-delà.
  useEffect(() => {
    try { sessionStorage.setItem(CLE_CONVERSATION, JSON.stringify(tours.slice(-20))); } catch { /* navigation privée */ }
    fin.current?.scrollIntoView({ block: "end" });
  }, [tours, occupe]);

  useEffect(() => {
    if (!ouvert) return;
    champ.current?.focus();
    const echap = (e: KeyboardEvent) => { if (e.key === "Escape") fermer(); };
    window.addEventListener("keydown", echap);
    return () => window.removeEventListener("keydown", echap);
  }, [ouvert, fermer]);

  useEffect(() => () => enCours.current?.abort(), []);

  async function demander(texte: string) {
    const propre = texte.trim();
    if (!propre || occupe) return;
    const suite: Tour[] = [...tours, { role: "utilisateur", texte: propre }];
    setTours(suite);
    setSaisie("");
    setErreur(null);
    setOccupe(true);
    const ctrl = new AbortController();
    enCours.current = ctrl;
    try {
      const r = await api.agent(
        { messages: suite.slice(-12).map(({ role, texte }) => ({ role, texte: texte.slice(0, 2000) })), langue, page: window.location.pathname, aujourdhui: aujourdhui() },
        AbortSignal.any([ctrl.signal, AbortSignal.timeout(90_000)]),
      );
      setTours((ts) => [...ts, { role: "assistant", texte: r.reponse, cartes: r.cartes }]);
    } catch (e) {
      if (!ctrl.signal.aborted) setErreur(e instanceof ErreurApi ? e.message : String(e));
    } finally {
      setOccupe(false);
      enCours.current = null;
    }
  }

  function nouvelle() {
    enCours.current?.abort();
    setTours([]);
    setErreur(null);
    champ.current?.focus();
  }

  return (
    <section id="sf-panneau-assistant" className="sf-panneau" aria-labelledby="sf-panneau-titre" hidden={!ouvert}>
      <header className="sf-panneau__tete">
        <h2 id="sf-panneau-titre" className="sf-h4"><T k="bulle.titre" /></h2>
        <div className="flex items-center gap-2">
          {tours.length > 0 && (
            <button type="button" className="sf-small underline" onClick={nouvelle}><T k="bulle.effacer" /></button>
          )}
          <button type="button" className="sf-panneau__fermer" onClick={fermer} aria-label={t("bulle.fermer")}>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
      </header>

      <div className="sf-panneau__fil" aria-live="polite">
        {tours.length === 0 && (
          <div className="space-y-s2">
            <p className="sf-small"><T k="bulle.intro" /></p>
            <ul className="flex flex-wrap gap-2">
              {(["bulle.ex1", "bulle.ex2", "bulle.ex3", "bulle.ex4"] as const).map((k) => (
                <li key={k}>
                  <button type="button" className="sf-puce" disabled={!enReseau} onClick={() => demander(t(k))}><T k={k} /></button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {tours.map((tour, i) => (
          <div key={i} className={tour.role === "utilisateur" ? "sf-msg sf-msg--moi" : "sf-msg"}>
            <p className="whitespace-pre-wrap">{tour.texte}</p>
            {tour.role === "assistant" && <LireAVoixHaute textes={[tour.texte]} libelle="voix.ecouterMsg" compact />}
            {tour.cartes?.map((c, j) => <Carte key={j} carte={c} fermer={fermer} question={tours.slice(0, i).findLast((x) => x.role === "utilisateur")?.texte} />)}
          </div>
        ))}
        {occupe && <p className="sf-small text-texte-doux" role="status"><T k="bulle.reflexion" /></p>}
        {erreur && <p className="sf-small font-bold" role="alert">{erreur}</p>}
        <div ref={fin} />
      </div>

      {enReseau ? (
        <form className="sf-panneau__pied" onSubmit={(e) => { e.preventDefault(); demander(saisie); }}>
          <label htmlFor="sf-assistant-champ" className="sr-only"><T k="bulle.label" /></label>
          <textarea
            id="sf-assistant-champ"
            ref={champ}
            rows={2}
            maxLength={2000}
            value={saisie}
            placeholder={t("bulle.placeholder")}
            onChange={(e) => setSaisie(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); demander(saisie); } }}
            className="w-full resize-none rounded-btn border-2 border-bordure bg-surface p-2 sf-small focus:border-blue"
          />
          <div className="flex items-center justify-between gap-2">
            <p className="sf-micro text-texte-doux"><T k="bulle.local" /></p>
            <button type="submit" className="sf-btn sf-btn--a11y shrink-0" disabled={occupe || !saisie.trim()}><T k="bulle.envoyer" /></button>
          </div>
        </form>
      ) : (
        <div className="sf-panneau__pied">
          <p className="sf-small"><T k="bulle.horsLigne" /></p>
          <Link href="/session/nouvelle" className="sf-btn sf-btn--a11y" onClick={fermer}><T k="bulle.horsLigneLien" /></Link>
        </div>
      )}
    </section>
  );
}

/** question : message de l'utilisateur qui a mené à cette carte (repli si la carte n'a pas le texte vérifié). */
function Carte({ carte, fermer, question }: { carte: CarteAgent; fermer: () => void; question?: string }) {
  if (carte.type === "lien") {
    const cle = `bulle.page.${carte.page}` as Cle;
    return (
      <Link href={carte.href} className="sf-carte-lien" onClick={fermer}>
        {carte.titre ? <>{carte.titre} →</> : <><T k={cle} /> →</>}
      </Link>
    );
  }
  if (carte.type === "fiabilite") {
    return (
      <div className="sf-carte">
        <p className="sf-caption uppercase text-texte-doux"><T k="bulle.fiabilite" /></p>
        <p><strong className="sf-h3 tabular-nums">{carte.score}/100</strong> · {carte.verdict}{carte.incertitude != null && <> · <T k="bulle.marge" v={{ n: carte.incertitude }} /></>}</p>
        <Link
          href="/verifier"
          className="sf-small"
          onClick={() => {
            try { sessionStorage.setItem(CLE_VERIFIER_ASSISTANT, JSON.stringify({ texte: carte.texte || question || "", resultat: carte.resultat ?? null, mode: carte.mode })); } catch { /* navigation privée */ }
            fermer();
          }}
        >
          <T k="bulle.fiabiliteDetail" /> →
        </Link>
      </div>
    );
  }
  return <CarteSession carte={carte} fermer={fermer} />;
}

function CarteSession({ carte, fermer }: { carte: Extract<CarteAgent, { type: "session" }>; fermer: () => void }) {
  const [etat, setEtat] = useState<"pret" | "envoi" | { id?: string; enFile: boolean } | { erreur: string }>("pret");
  const clientUuid = useRef<string | null>(null); // un identifiant par fiche : pas de doublon si on reclique
  const router = useRouter();
  const langue = useLangue();
  const f = carte.fiche;
  const pollution = (l: "fr" | "en") =>
    POLLUTIONS.filter((p) => f.pollution?.[p.cle as keyof typeof f.pollution] === true).map((p) => libelleL(l, "pollution", p.cle)).join(", ");

  async function envoyer() {
    setEtat("envoi");
    const fiche: NouvelleSession & { client_uuid: string } = {
      ...f,
      client_uuid: (clientUuid.current ??= crypto.randomUUID()),
      appareil_id: identifiantAppareil(),
      source: window.matchMedia("(display-mode: standalone)").matches ? "pwa" : "web",
    };
    try {
      const r = await envoyerOuMettreEnFile(fiche);
      setEtat({ id: r.session?.id, enFile: r.enFile });
    } catch (e) {
      const err = e as ErreurApi;
      setEtat({ erreur: [err.message, ...(err.details ?? [])].join(" · ") });
    }
  }

  function modifier() {
    try { sessionStorage.setItem(CLE_FICHE_ASSISTANT, JSON.stringify(f)); } catch { /* navigation privée */ }
    fermer();
    router.push("/session/nouvelle?depuis=assistant");
  }

  const envoyee = typeof etat === "object" && !("erreur" in etat);
  return (
    <div className="sf-carte space-y-1">
      <p className="sf-caption uppercase text-texte-doux"><T k="bulle.fiche" /></p>
      <p className="font-bold">{carte.spot_nom ?? f.spot_id}{carte.ville && <span className="font-normal"> · {carte.ville}</span>}</p>
      <p className="sf-small">
        {langue === "en" ? dateLongueEn(f.date) : dateLongue(f.date)}
        {f.heure_debut && ` · ${f.heure_debut}${f.heure_fin ? `–${f.heure_fin}` : ""}`}
        {f.duree_min != null && ` · ${duree(f.duree_min)}`}
        {f.discipline && ` · ${libelleL(langue, "discipline", f.discipline)}`}
      </p>
      {pollution(langue) && <p className="sf-small"><T k="fiche.pollutionObservee" /> {pollution(langue).toLowerCase()}</p>}
      {envoyee ? (
        <p className="sf-small font-bold" role="status">
          {etat.enFile ? <T k="bulle.ficheEnFile" /> : <T k="bulle.ficheEnvoyee" />}{" "}
          {etat.id && <Link href={`/sessions/${etat.id}`} onClick={fermer}><T k="bulle.voirFiche" /></Link>}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button type="button" className="sf-btn sf-btn--a11y" onClick={envoyer} disabled={etat === "envoi"}>
            <T k={etat === "envoi" ? "bulle.ficheEnvoi" : "bulle.ficheEnvoyer"} />
          </button>
          <button type="button" className="sf-small underline" onClick={modifier}><T k="bulle.ficheModifier" /></button>
        </div>
      )}
      {typeof etat === "object" && "erreur" in etat && <p className="sf-small font-bold" role="alert">{etat.erreur}</p>}
    </div>
  );
}
