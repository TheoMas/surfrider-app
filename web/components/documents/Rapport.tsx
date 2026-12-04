"use client";
// Rapport final de DocAgent : confidentialité et frugalité, onglets par agent (clavier : flèches, Début, Fin),
// exports .md et .json (/api/ia/reports/:id/export). Le contenu vient des agents ; les libellés, des dictionnaires.
import { useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import type { Cle } from "@/lib/i18n";
import { useLangue, useT } from "@/lib/i18n/client";
import { nombre, secondes } from "@/lib/documents/format";
import { urlExport } from "@/lib/documents/flux";
import type { Probleme, Rapport as TRapport, Resultats } from "@/lib/documents/types";

const ONGLETS = ["synthese", "correcteur", "coherence", "fiabilite", "structureur", "analyste"] as const;
type Onglet = (typeof ONGLETS)[number];

const CONF: Record<string, Cle> = { machine: "documents.conf.machine", "réseau privé": "documents.conf.reseau", internet: "documents.conf.internet" };

export function Rapport({ rapport, surAppliquer, titreRef }: {
  rapport: TRapport;
  surAppliquer?: (texte: string) => void;
  titreRef?: Ref<HTMLHeadingElement>;
}) {
  const t = useT();
  const l = useLangue();
  const onglets = ONGLETS.filter((id) => rapport.results[id]);
  const [choisi, setChoisi] = useState<Onglet | null>(null);
  const actif = choisi && onglets.includes(choisi) ? choisi : onglets[0];
  const boutons = useRef<Record<string, HTMLButtonElement | null>>({});

  const f = rapport.frugalite;
  const degrade = !rapport.ai?.available || Object.values(rapport.runs ?? {}).some((r) => r.mode !== "ia");

  function clavier(e: KeyboardEvent, i: number) {
    const n = onglets.length;
    const j = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (j < 0) return;
    e.preventDefault();
    setChoisi(onglets[j]);
    boutons.current[onglets[j]]?.focus();
  }

  return (
    <section aria-labelledby="titre-rapport" className="sf-container pb-s6">
      <h2 id="titre-rapport" ref={titreRef} tabIndex={-1} className="sf-h2 mb-s4 scroll-mt-s3 focus:outline-none">{t("documents.rapport.titre")}</h2>
      <div className="overflow-hidden rounded-btn border border-bordure bg-surface">
        {f && (
          <p className={`sf-small border-b border-bordure px-s3 py-s2 ${f.confidentialite === "internet" ? "text-warn" : "text-ok"}`}>
            {CONF[f.confidentialite] ? t(CONF[f.confidentialite]) : f.confidentialite}
            {" · "}{t("documents.rapport.horsMachine")} <strong>{f.donnees_envoyees_hors_machine}</strong>
            {" · "}{t("documents.rapport.frugalite", { tokens: nombre(l, f.tokens_generes), lus: nombre(l, f.tokens_lus), temps: secondes(l, f.duree_totale_ms) })}
            {f.serveurs?.length ? <><br /><span className="text-texte-doux">{t("documents.rapport.serveurs", { liste: f.serveurs.join(" + ") })}</span></> : null}
          </p>
        )}
        {degrade && (
          <p className="sf-small border-b border-bordure bg-doux px-s3 py-s2 font-bold text-warn">
            {t("documents.rapport.degrade", { raison: rapport.ai?.reason || t("documents.rapport.degradeRaison") })}
          </p>
        )}

        <div role="tablist" aria-label={t("documents.rapport.onglets")} className="flex overflow-x-auto border-b border-bordure">
          {onglets.map((id, i) => (
            <button
              key={id} id={`onglet-${id}`} type="button" role="tab"
              ref={(b) => { boutons.current[id] = b; }}
              aria-selected={id === actif} aria-controls="panneau-rapport" tabIndex={id === actif ? 0 : -1}
              onClick={() => setChoisi(id)} onKeyDown={(e) => clavier(e, i)}
              className="min-h-11 shrink-0 whitespace-nowrap border-b-4 border-transparent px-s3 font-bold text-texte-doux transition-colors hover:bg-doux hover:text-texte aria-selected:border-blue aria-selected:text-texte"
            >
              {t(`documents.onglet.${id}` as Cle)}
            </button>
          ))}
        </div>
        {actif && (
          <div id="panneau-rapport" role="tabpanel" aria-labelledby={`onglet-${actif}`} tabIndex={0} className="max-h-[70vh] overflow-auto p-s3 sm:p-s4">
            <Panneau id={actif} rapport={rapport} surAppliquer={surAppliquer} />
          </div>
        )}
        <div className="flex flex-wrap gap-s2 border-t border-bordure p-s3">
          <a className="sf-btn sf-btn--ghost" href={urlExport(rapport.id, "md")} download>{t("documents.rapport.exportMd")}</a>
          <a className="sf-btn sf-btn--ghost" href={urlExport(rapport.id, "json")} download>{t("documents.rapport.exportJson")}</a>
        </div>
      </div>
    </section>
  );
}

const Titre = ({ children }: { children: ReactNode }) => <h3 className="sf-h3 mb-s1 mt-s3 first:mt-0">{children}</h3>;
/** Pastille : marine sur ciel par défaut ; « ok » et « warn » en couleur d'état sur fond de carte (contraste AA). */
const Etiquette = ({ children, ton }: { children: ReactNode; ton?: "ok" | "warn" }) => (
  <span className={`inline-block rounded-pill px-s2 sf-micro font-bold ${ton ? `bg-surface ring-1 ring-bordure ${ton === "ok" ? "text-ok" : "text-warn"}` : "bg-badge text-badge-texte"}`}>{children}</span>
);
const Score = ({ children }: { children: ReactNode }) => <p className="text-3xl font-bold tabular-nums">{children}</p>;

function Panneau({ id, rapport, surAppliquer }: { id: Onglet; rapport: TRapport; surAppliquer?: (texte: string) => void }) {
  const t = useT();
  const R: Resultats = rapport.results;
  const st = rapport.stats;
  const liste = "list-disc space-y-1 pl-5";

  switch (id) {
    case "synthese": {
      const r = R.synthese!;
      return (
        <div className="sf-texte space-y-s2">
          <p className="font-bold">{r.tldr}</p>
          <p>{r.resume}</p>
          <Titre>{t("documents.synthese.points")}</Titre>
          <ul className={liste}>{r.points_cles.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </div>
      );
    }
    case "correcteur": {
      const r = R.correcteur!;
      return (
        <div className="space-y-s3">
          <p className="sf-small text-texte-doux">{t("documents.correcteur.resume", { n: r.corrections.length, avant: st.lisibilite_avant, apres: st.lisibilite_apres ?? "?" })}</p>
          {surAppliquer && r.texte_corrige && (
            <button type="button" className="sf-btn sf-btn--ghost" onClick={() => surAppliquer(r.texte_corrige)}>{t("documents.correcteur.appliquer")}</button>
          )}
          <ul className="space-y-s1">
            {r.corrections.map((c, i) => (
              <li key={i}>
                <del className="text-bad">{c.original}</del> → <ins className="font-bold text-ok no-underline">{c.correction}</ins>{" "}
                <span className="sf-small text-texte-doux">{c.type} : {c.explication}</span>
              </li>
            ))}
          </ul>
          <Titre>{t("documents.correcteur.texte")}</Titre>
          <pre className="whitespace-pre-wrap font-sans">{r.texte_corrige}</pre>
        </div>
      );
    }
    case "coherence": {
      const r = R.coherence!;
      const v = r.verification ?? {};
      return (
        <div className="space-y-s2">
          <Score>{r.score_coherence}/100</Score>
          <p className="sf-small text-texte-doux">
            {t("documents.coherence.detecte", { par: r.detecte_par })}{" "}
            {v.statut === "vérifié" ? <Etiquette>{t("documents.coherence.relu", { par: v.par ?? "" })}</Etiquette>
              : v.statut === "non vérifié" ? <Etiquette>{t("documents.coherence.nonVerifie", { raison: v.raison ?? "" })}</Etiquette> : null}
            {" · "}{t("documents.coherence.score", { methode: r.methode })}
          </p>
          {r.problemes.length ? r.problemes.map((p, i) => <ProblemeBloc key={i} p={p} />) : <p>{t("documents.coherence.aucun")}</p>}
          {!!r.ecartes?.length && (
            <details className="mt-s2">
              <summary className="flex min-h-11 cursor-pointer items-center font-bold text-texte-doux">{t("documents.coherence.ecartes", { n: r.ecartes.length })}</summary>
              {r.ecartes.map((p, i) => <ProblemeBloc key={i} p={p} ecarte />)}
            </details>
          )}
        </div>
      );
    }
    case "fiabilite": {
      const r = R.fiabilite!;
      const deux = r.avis_independants === 2;
      return (
        <div className="space-y-s3">
          <Score>
            {r.score_global}/100
            {r.incertitude_points != null && <span className="sf-small font-normal text-texte-doux"> ± {r.incertitude_points}</span>}
            {" · "}{r.verdict}
          </Score>
          <p className="sf-small text-texte-doux">
            {deux && <>{t("documents.fiabilite.notes", { modeles: r.modeles.join(t("documents.et")) })} </>}
            {t("documents.fiabilite.methode", { methode: r.methode })}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[32rem] border-collapse sf-small">
              <thead>
                <tr className="text-left">
                  <th scope="col" className="border-b border-bordure p-s1">{t("documents.fiabilite.critere")}</th>
                  <th scope="col" className="border-b border-bordure p-s1">{t("documents.fiabilite.poids")}</th>
                  <th scope="col" className="border-b border-bordure p-s1">{t("documents.fiabilite.note")}</th>
                  {deux && r.modeles.map((m) => <th key={m} scope="col" className="border-b border-bordure p-s1">{m.split(" · ")[0]}</th>)}
                  <th scope="col" className="border-b border-bordure p-s1">{t("documents.fiabilite.pourquoi")}</th>
                </tr>
              </thead>
              <tbody>
                {r.criteres.map((c) => (
                  <tr key={c.nom} className="align-top">
                    <th scope="row" className="border-b border-bordure p-s1 text-left">{c.nom}</th>
                    <td className="border-b border-bordure p-s1 tabular-nums">{c.poids}</td>
                    <td className="border-b border-bordure p-s1 tabular-nums">
                      {c.score}/10
                      <span aria-hidden className="mt-1 block h-1.5 rounded-pill bg-blue" style={{ width: `${Math.max(0, Math.min(10, c.score)) * 10}%` }} />
                      {(c.ecart ?? 0) >= 3 && <Etiquette ton="warn">{t("documents.fiabilite.desaccord")}</Etiquette>}
                    </td>
                    {deux && r.modeles.map((m) => <td key={m} className="border-b border-bordure p-s1 tabular-nums">{c.avis.find((a) => a.par === m)?.score ?? "-"}</td>)}
                    <td className="border-b border-bordure p-s1">
                      {c.justification}
                      {!!c.extraits?.length && <em className="mt-1 block text-texte-doux">{c.extraits.map((x) => `« ${x} »`).join(" ")}</em>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {r.incertitudes.length > 0 && (
            <>
              <Titre>{t("documents.fiabilite.incertain")}</Titre>
              <ul className={liste}>{r.incertitudes.map((x, i) => <li key={i}>{x}</li>)}</ul>
            </>
          )}
        </div>
      );
    }
    case "structureur": {
      const r = R.structureur!;
      const vide = !r.champs.length && !r.dates.length && !r.actions.length;
      return (
        <div className="space-y-s2">
          {r.champs.length > 0 && (
            <>
              <Titre>{t("documents.donnees.champs")}</Titre>
              <table className="w-full border-collapse sf-small">
                <tbody>
                  {r.champs.map((c, i) => (
                    <tr key={i} className="align-top">
                      <th scope="row" className="border-b border-bordure p-s1 text-left">{c.cle}</th>
                      <td className="border-b border-bordure p-s1">{c.valeur}</td>
                      <td className="border-b border-bordure p-s1 text-texte-doux">{c.categorie}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {r.dates.length > 0 && (
            <>
              <Titre>{t("documents.donnees.chronologie")}</Titre>
              <ul className={liste}>{r.dates.map((d, i) => <li key={i}><strong>{d.date}</strong> : {d.evenement}</li>)}</ul>
            </>
          )}
          {r.actions.length > 0 && (
            <>
              <Titre>{t("documents.donnees.actions")}</Titre>
              <ul className={liste}>
                {r.actions.map((a, i) => (
                  <li key={i}>{a.action}{a.responsable ? ` : ${a.responsable}` : ""}{a.echeance && <span className="text-texte-doux"> ({a.echeance})</span>}</li>
                ))}
              </ul>
            </>
          )}
          {vide && <p>{t("documents.donnees.aucune")}</p>}
        </div>
      );
    }
    case "analyste": {
      const r = R.analyste!;
      const lignes: Array<[Cle, string]> = [
        ["documents.analyste.titre", r.titre], ["documents.analyste.type", r.type_document], ["documents.analyste.langue", r.langue],
        ["documents.analyste.sujet", r.sujet], ["documents.analyste.public", r.public_cible], ["documents.analyste.ton", r.ton],
      ];
      return (
        <div className="space-y-s2">
          <table className="w-full border-collapse sf-small">
            <tbody>
              {lignes.map(([k, v]) => (
                <tr key={k} className="align-top">
                  <th scope="row" className="w-1/3 border-b border-bordure p-s1 text-left">{t(k)}</th>
                  <td className="border-b border-bordure p-s1">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {r.sections.length > 0 && (
            <>
              <Titre>{t("documents.analyste.sections")}</Titre>
              <ul className={liste}>{r.sections.map((s, i) => <li key={i}><strong>{s.titre}</strong>{s.resume ? ` : ${s.resume}` : ""}</li>)}</ul>
            </>
          )}
          {r.entites.length > 0 && (
            <>
              <Titre>{t("documents.analyste.entites")}</Titre>
              <ul className="flex flex-wrap gap-s1">{r.entites.map((e, i) => <li key={i}><Etiquette>{e.type} : {e.valeur}</Etiquette></li>)}</ul>
            </>
          )}
        </div>
      );
    }
  }
}

/** Une alerte de cohérence. La gravité est écrite en toutes lettres (la couleur n'est jamais seule). */
function ProblemeBloc({ p, ecarte = false }: { p: Probleme; ecarte?: boolean }) {
  const t = useT();
  const trait = ecarte ? "border-bordure" : p.gravite === "haute" ? "border-bad" : p.gravite === "moyenne" ? "border-warn" : "border-bordure";
  return (
    <div className={`my-s2 space-y-1 rounded-btn border-l-4 bg-doux px-s3 py-s2 ${trait}`}>
      <p>
        <strong className="capitalize">{p.type.replaceAll("_", " ")}</strong> <span className="text-texte-doux">({p.gravite})</span>{" "}
        {p.verifie_par === "calcul" ? <Etiquette ton="ok">{t("documents.coherence.calcul")}</Etiquette>
          : p.confirme ? <Etiquette ton="ok">{t("documents.coherence.confirme")}</Etiquette> : null}
      </p>
      <p>{p.explication}</p>
      {p.extrait && <p><em>« {p.extrait} »</em></p>}
      <p>→ {p.suggestion}{p.source && <span className="sf-small text-texte-doux"> {t("documents.coherence.source", { source: p.source })}</span>}</p>
      {ecarte ? <p className="sf-small text-texte-doux">{t("documents.coherence.ecarte", { raison: p.raison_ecart ?? "" })}</p>
        : p.commentaire_relecteur ? <p className="sf-small text-texte-doux">{t("documents.coherence.relecteur", { commentaire: p.commentaire_relecteur })}</p> : null}
    </div>
  );
}
