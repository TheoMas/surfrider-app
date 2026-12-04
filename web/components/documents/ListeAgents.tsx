"use client";
// Les agents, leur rôle et leur état en direct (temps, tokens générés et lus, débit), plus le total.
// Aucun nom de machine : les agents sont désignés par leur rôle (GET /api/ia/status → roles).
import type { Ref } from "react";
import { texte, type Cle, type Langue } from "@/lib/i18n";
import { useLangue, useT } from "@/lib/i18n/client";
import { ligneMesures, nombre, secondes } from "@/lib/documents/format";
import { AGENTS_PAR_DEFAUT, totaux, verificationCroisee, type Suivi } from "@/lib/documents/suivi";
import type { EtatAgent, RoleAgent, SuiviAgent } from "@/lib/documents/types";

/** Libellés d'un agent : dictionnaire si l'agent est connu, sinon ce que dit l'API. */
function libelles(l: Langue, r: RoleAgent) {
  const k = (champ: string) => `documents.agent.${r.id}.${champ}` as Cle;
  const connu = (champ: string) => texte("fr", k(champ)) !== k(champ);
  return {
    nom: connu("nom") ? texte(l, k("nom")) : r.label,
    role: connu("role") ? texte(l, k("role")) : r.role,
    pendant: connu("pendant") ? texte(l, k("pendant")) : r.pendant,
  };
}

const STYLES: Record<EtatAgent, { trait: string; statut: string }> = {
  attente: { trait: "border-bordure", statut: "text-texte-doux" },
  running: { trait: "border-blue", statut: "text-accent motion-safe:animate-pulse" },
  ia: { trait: "border-ok", statut: "text-ok" },
  degrade: { trait: "border-warn", statut: "text-warn" },
  annule: { trait: "border-bordure", statut: "text-texte-doux" },
};

export function ListeAgents({ roles, suivi, maintenant, titreRef }: {
  roles: RoleAgent[];
  suivi: Suivi;
  maintenant: number;
  titreRef?: Ref<HTMLHeadingElement>;
}) {
  const t = useT();
  const l = useLangue();
  const liste: RoleAgent[] = roles.length ? roles : AGENTS_PAR_DEFAUT.map((id) => ({ id, label: id, role: "", pendant: "" }));
  const verif = verificationCroisee(suivi.runs);

  function statut(etat: EtatAgent, r?: SuiviAgent) {
    if (etat === "running") return t("documents.etat.running", { t: secondes(l, maintenant - (r?.debut ?? maintenant)) });
    if (etat === "ia") return r?.ms != null ? t("documents.etat.ia", { t: secondes(l, r.ms) }) : t("documents.etat.iaSansTemps");
    if (etat === "degrade") return r?.ms != null ? t("documents.etat.degrade", { t: secondes(l, r.ms) }) : t("documents.etat.degradeSansTemps");
    if (etat === "annule") return t("documents.etat.annule");
    return t("documents.etat.attente");
  }

  function mesures(id: string, r?: SuiviAgent & { seulModele?: boolean }) {
    if (!r) return "";
    if (id === "verification" && r.etat === "ia" && r.seulModele) return t("documents.mesures.seulModele");
    if (r.etat === "ia") return ligneMesures(l, r);
    if (r.etat === "degrade" && r.reason) return t("documents.mesures.sansModele", { raison: r.reason });
    return "";
  }

  let cout: string;
  if (suivi.phase === "repos") cout = t("documents.cout.attente");
  else if (suivi.phase === "refus") cout = t("documents.cout.nonLancee");
  else {
    const tt = totaux(suivi.runs);
    const fin = suivi.phase === "fini" ? suivi.fin ?? maintenant : maintenant;
    cout = t("documents.cout.ligne", {
      etat: suivi.phase === "fini" ? t("documents.cout.fini") : t("documents.cout.cours"),
      finis: tt.finis,
      attendus: tt.attendus,
      tokens: nombre(l, tt.tokens),
      lus: nombre(l, tt.lus),
      temps: secondes(l, Math.max(0, fin - suivi.debut)),
    });
  }

  return (
    <section aria-labelledby="titre-agents" className="sf-container py-s6">
      <h2 id="titre-agents" ref={titreRef} tabIndex={-1} className="sf-h2 mb-s3 scroll-mt-s3 focus:outline-none">{t("documents.agents.titre")}</h2>
      <p className="sf-texte mb-s4 text-texte-doux">{t("documents.agents.chapo")}</p>
      <p className="mb-s4 rounded-btn bg-doux px-s3 py-s2 font-bold tabular-nums">{cout}</p>
      <ol className="grid gap-x-s5 gap-y-s4 md:grid-cols-2">
        {liste.map((role) => {
          const r = role.id === "verification" ? verif ?? undefined : suivi.runs[role.id];
          const etat: EtatAgent = r?.etat ?? "attente";
          const lib = libelles(l, role);
          const m = mesures(role.id, r);
          return (
            <li key={role.id} data-agent={role.id} data-etat={etat}
              className={`grid grid-cols-[1fr_auto] gap-x-s3 gap-y-s1 border-t-2 pt-s3 transition-colors duration-300 ${STYLES[etat].trait}`}>
              <h3 className="sf-h3">{lib.nom}</h3>
              <span className={`sf-small whitespace-nowrap font-bold tabular-nums ${STYLES[etat].statut}`}>{statut(etat, r)}</span>
              {lib.role && <span className="col-span-2 font-bold">{lib.role}</span>}
              {lib.pendant && <p className="col-span-2 text-texte-doux">{lib.pendant}</p>}
              {m && <p className="sf-small col-span-2 tabular-nums">{m}</p>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
