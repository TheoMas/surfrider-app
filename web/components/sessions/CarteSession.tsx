import Link from "next/link";
import type { Session } from "@/lib/api/types";
import { dateCourte, duree, POLLUTIONS } from "@/lib/format";
import { Bi, T } from "@/components/i18n/T";
import { dateCourteEn, libelleL } from "@/lib/i18n";

/** Badge « démo » ou « non vérifiée (envoyée depuis un terminal) », ou rien pour une fiche vérifiée. */
export function BadgeStatut({ s, className = "" }: { s: Pick<Session, "source" | "statut">; className?: string }) {
  const cle = s.source === "demo" ? "statut.demo" : s.statut === "non_verifiee" ? "statut.non_verifiee" : null;
  if (!cle) return null;
  return (
    <span className={`sf-badge shrink-0 ${s.source === "demo" ? "ring-1 ring-bordure" : ""} ${className}`}>
      <T k={cle} />
    </span>
  );
}

/** Une session dans une liste (carte à plat, sans ombre). */
export function CarteSession({ s, avecSpot = true }: { s: Session; avecSpot?: boolean }) {
  const cles = POLLUTIONS.filter((p) => s.pollution?.[p.cle as keyof typeof s.pollution] === true).map((p) => p.cle);
  const liste = (l: "fr" | "en") => cles.map((k) => libelleL(l, "pollution", k)).concat(s.pollution?.autre ? [s.pollution.autre] : []).join(", ").toLowerCase();
  const details = (l: "fr" | "en") =>
    [avecSpot && (l === "en" ? dateCourteEn(s.date) : dateCourte(s.date)), duree(s.duree_min), s.discipline && libelleL(l, "discipline", s.discipline), s.pseudo].filter(Boolean).join(" · ");
  return (
    <Link href={`/sessions/${s.id}`} className="block h-full rounded-btn bg-surface p-s3 no-underline outline-offset-2 hover:underline">
      <span className="block sf-h4">{avecSpot ? s.spot_nom ?? s.spot_id : <Bi fr={dateCourte(s.date)} en={dateCourteEn(s.date)} />}</span>
      <span className="sf-small mt-1 block font-normal text-texte-doux">
        <Bi fr={details("fr")} en={details("en")} />
      </span>
      {liste("fr") && <span className="sf-caption mt-s2 block"><T k="fiche.pollutionObservee" /> <Bi fr={liste("fr")} en={liste("en")} /></span>}
      <BadgeStatut s={s} className="mt-s2" />
    </Link>
  );
}
