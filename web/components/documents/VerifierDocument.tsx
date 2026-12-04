"use client";
// DocAgent dans Next : texte (ou fichier) → flux SSE des agents → rapport. Remplace l'ancienne page /docagent
// servie par l'API. La garde d'accès (équipe et plus) est celle de app/admin/layout.tsx ; ici, on gère seulement
// une session qui expire en cours de route (401/403 renvoyés par l'API).
import { useEffect, useReducer, useRef, useState } from "react";
import { useLangue, useT } from "@/lib/i18n/client";
import { nombre } from "@/lib/documents/format";
import { lancerAnalyse, lireRoles, RefusAnalyse, type Source } from "@/lib/documents/flux";
import { reduire, SUIVI_VIDE } from "@/lib/documents/suivi";
import type { EvenementFlux, RoleAgent } from "@/lib/documents/types";
import { AlerteRefus, useAttente, type Refus } from "./AlerteRefus";
import { DepotFichier, type MessageDepot } from "./DepotFichier";
import { ListeAgents } from "./ListeAgents";
import { Rapport } from "./Rapport";
import { CommandeTerminal } from "./CommandeTerminal";

/** Même limite que l'API (MAX_CHARS de api/src/documents/routes.js). */
const MAX = 60_000;

export function VerifierDocument() {
  const t = useT();
  const l = useLangue();
  // null = champ jamais touché : il affiche l'exemple « compte rendu » dans la langue courante.
  const [saisi, setSaisi] = useState<string | null>(null);
  const valeur = saisi ?? t("documents.exemple.cr.texte");
  const [roles, setRoles] = useState<RoleAgent[]>([]);
  const [suivi, envoyer] = useReducer(reduire, SUIVI_VIDE);
  const [maintenant, setMaintenant] = useState(0);
  const [refus, setRefus] = useState<Refus | null>(null);
  const reste = useAttente(refus?.jusqua ?? null);
  const [depot, setDepot] = useState<MessageDepot>(null);
  const [erreurChamp, setErreurChamp] = useState<string | null>(null);
  const [annonce, setAnnonce] = useState("");
  const ctrl = useRef<AbortController | null>(null);
  const champ = useRef<HTMLTextAreaElement>(null);
  const titreAgents = useRef<HTMLHeadingElement>(null);
  const titreRapport = useRef<HTMLHeadingElement>(null);

  const occupe = suivi.phase === "cours";
  const bloque = occupe || reste > 0;

  useEffect(() => {
    const c = new AbortController();
    lireRoles(c.signal).then((r) => { if (!c.signal.aborted) setRoles(r); });
    return () => c.abort();
  }, []);

  // Chronomètre : le temps des agents en cours défile (200 ms), comme sur l'ancienne page.
  useEffect(() => {
    if (!occupe) return;
    const id = setInterval(() => setMaintenant(Date.now()), 200);
    return () => clearInterval(id);
  }, [occupe]);

  // Rapport reçu : le focus va à son titre (lecteurs d'écran), qui défile dans la vue.
  const idRapport = suivi.rapport?.id;
  useEffect(() => {
    if (idRapport) titreRapport.current?.focus();
  }, [idRapport]);

  // Interrompre l'analyse si la page est quittée (le serveur libère alors les modèles).
  useEffect(() => () => ctrl.current?.abort(), []);

  async function lancer(source: Source) {
    if (bloque) return;
    setRefus(null);
    setErreurChamp(null);
    const c = new AbortController();
    ctrl.current = c;
    const t0 = Date.now();
    envoyer({ type: "debut", maintenant: t0 });
    setMaintenant(t0);
    setAnnonce(t("documents.annonce.cours"));
    let premier = true;
    const surEvenement = (e: EvenementFlux) => {
      const m = Date.now();
      envoyer({ type: "evenement", e, maintenant: m });
      setMaintenant(m);
      if (premier) {
        premier = false;
        // Le flux a démarré : on montre les agents au travail.
        const doux = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        titreAgents.current?.scrollIntoView({ behavior: doux ? "smooth" : "auto", block: "start" });
      }
      if (e.type === "document") {
        setSaisi(e.texte);
        const n = nombre(l, e.caracteres);
        setDepot({ texte: t(e.tronque ? "documents.depot.luTronque" : "documents.depot.lu", { nom: e.nom, n }), erreur: false });
      }
      if (e.type === "error") setAnnonce(t("documents.refus.flux", { message: e.message }));
      if (e.type === "done") setAnnonce(t("documents.annonce.finie"));
    };
    try {
      await lancerAnalyse(source, surEvenement, c.signal);
      envoyer({ type: "fin", maintenant: Date.now() });
    } catch (e) {
      if (c.signal.aborted) {
        envoyer({ type: "fin", maintenant: Date.now() });
        setAnnonce(t("documents.annonce.arretee"));
      } else {
        const r = e instanceof RefusAnalyse ? e : new RefusAnalyse("", 0);
        envoyer({ type: "refus" });
        setDepot(null);
        setAnnonce("");
        setRefus({
          status: r.status,
          message: r.message,
          jusqua: r.reessayerDansS && (r.status === 429 || r.status === 503) ? Date.now() + r.reessayerDansS * 1000 : null,
        });
      }
    } finally {
      if (ctrl.current === c) ctrl.current = null;
    }
  }

  function analyserTexte() {
    const propre = valeur.trim();
    if (!propre) {
      setErreurChamp(t("documents.texte.vide"));
      return champ.current?.focus();
    }
    if (propre.length > MAX) {
      setErreurChamp(t("documents.texte.tropLong", { n: nombre(l, propre.length), max: nombre(l, MAX) }));
      return champ.current?.focus();
    }
    setDepot(null);
    lancer({ texte: propre });
  }

  function analyserFichier(f: File) {
    setDepot({ texte: t("documents.depot.lecture", { nom: f.name }), erreur: false });
    lancer({ fichier: f });
  }

  return (
    <>
      <p role="status" aria-live="polite" className="sr-only">{annonce}</p>

      <section aria-labelledby="titre-outil" className="bg-doux py-s5 lg:pb-s6">
        <div className="sf-container">
          <h2 id="titre-outil" className="sr-only">{t("documents.outil.titre")}</h2>
          <div className="grid gap-s5 lg:grid-cols-[5fr_7fr] lg:items-start">
            <DepotFichier
              desactive={bloque} message={depot} surFichier={analyserFichier}
              surErreur={(texte) => setDepot({ texte, erreur: true })}
            />

            <form noValidate className="min-w-0" onSubmit={(e) => { e.preventDefault(); analyserTexte(); }}>
              <label htmlFor="doc" className="mb-s2 block font-bold">{t("documents.texte.label")}</label>
              <p id="aide-doc" className="sf-small mb-s2 text-texte-doux">{t("documents.texte.aide", { max: nombre(l, MAX) })}</p>
              <textarea
                id="doc" ref={champ} value={valeur} rows={10} readOnly={occupe}
                onChange={(e) => { setSaisi(e.target.value); if (erreurChamp) setErreurChamp(null); }}
                aria-describedby={`aide-doc${erreurChamp ? " doc-erreur" : ""}`} aria-invalid={!!erreurChamp}
                className="min-h-52 w-full resize-y rounded-btn border-2 border-bordure bg-surface p-s3 text-base leading-relaxed text-texte focus:border-blue aria-[invalid=true]:border-erreur"
              />
              {erreurChamp && <p id="doc-erreur" className="sf-small mt-1 font-bold text-erreur">{erreurChamp}</p>}

              <div role="group" aria-label={t("documents.exemples.aria")} className="my-s3 flex flex-wrap gap-s2">
                {(["cr", "intox"] as const).map((k) => (
                  <button key={k} type="button" disabled={occupe}
                    onClick={() => { setSaisi(t(`documents.exemple.${k}.texte`)); setErreurChamp(null); champ.current?.focus(); }}
                    className="min-h-11 rounded-btn border-2 border-bordure bg-surface px-s3 sf-small font-bold text-texte transition-colors hover:border-blue active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55">
                    {t(`documents.exemples.${k}`)}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-s3">
                <button type="submit" className="sf-btn" disabled={bloque} aria-describedby={refus ? "refus-analyse" : undefined}>
                  {occupe ? t("documents.enCours") : t("documents.analyser")}
                </button>
                {occupe && (
                  <button type="button" className="sf-btn sf-btn--ghost" onClick={() => ctrl.current?.abort()}>{t("documents.arreter")}</button>
                )}
              </div>

              <div id="refus-analyse" className="mt-s3 space-y-s2">
                {refus && <AlerteRefus refus={refus} reste={reste} />}
                {suivi.erreurFlux && (
                  <p role="alert" className="rounded-btn border-l-4 border-erreur bg-surface p-s3 font-bold text-erreur">
                    {t("documents.refus.flux", { message: suivi.erreurFlux })}
                  </p>
                )}
              </div>
            </form>
          </div>
        </div>
      </section>

      <ListeAgents roles={roles} suivi={suivi} maintenant={maintenant} titreRef={titreAgents} />

      {suivi.rapport && (
        <Rapport
          rapport={suivi.rapport} titreRef={titreRapport}
          surAppliquer={(texte) => {
            setSaisi(texte);
            setAnnonce(t("documents.correcteur.applique"));
            champ.current?.focus();
          }}
        />
      )}

      <CommandeTerminal />
    </>
  );
}
