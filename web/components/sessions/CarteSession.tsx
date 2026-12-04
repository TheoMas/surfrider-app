import Link from "next/link";
import type { Session } from "@/lib/api/types";
import { dateCourte, DISCIPLINES, duree, libelle, libelleStatut, POLLUTIONS } from "@/lib/format";

/** Badge « démo » ou « non vérifiée (envoyée depuis un terminal) », ou rien pour une fiche vérifiée. */
export function BadgeStatut({ s, className = "" }: { s: Pick<Session, "source" | "statut">; className?: string }) {
  const texte = libelleStatut(s);
  if (!texte) return null;
  return (
    <span className={`sf-badge shrink-0 ${s.source === "demo" ? "ring-1 ring-bordure" : ""} ${className}`}>
      {texte}
    </span>
  );
}

/** Une session dans une liste (carte à plat, sans ombre). */
export function CarteSession({ s, avecSpot = true }: { s: Session; avecSpot?: boolean }) {
  const pollution = POLLUTIONS.filter((p) => s.pollution?.[p.cle as keyof typeof s.pollution] === true).map((p) => p.libelle);
  if (s.pollution?.autre) pollution.push(s.pollution.autre);
  return (
    <Link href={`/sessions/${s.id}`} className="block h-full rounded-btn bg-surface p-s3 no-underline outline-offset-2 hover:underline">
      <span className="block sf-h4">{avecSpot ? s.spot_nom ?? s.spot_id : dateCourte(s.date)}</span>
      <span className="sf-small mt-1 block font-normal text-texte-doux">
        {[avecSpot && dateCourte(s.date), duree(s.duree_min), s.discipline && libelle(DISCIPLINES, s.discipline), s.pseudo].filter(Boolean).join(" · ")}
      </span>
      {pollution.length > 0 && <span className="sf-caption mt-s2 block">Pollution observée : {pollution.join(", ").toLowerCase()}</span>}
      <BadgeStatut s={s} className="mt-s2" />
    </Link>
  );
}
