import Link from "next/link";
import type { Session } from "@/lib/api/types";
import { dateCourte, DISCIPLINES, duree, POLLUTIONS } from "@/lib/format";

/** Une session dans une liste (carte à plat, sans ombre). */
export function CarteSession({ s, avecSpot = true }: { s: Session; avecSpot?: boolean }) {
  const pollution = Object.entries(POLLUTIONS).filter(([k]) => s.pollution?.[k as keyof typeof s.pollution] === true).map(([, l]) => l);
  return (
    <Link href={`/sessions/${s.id}`} className="block rounded-btn bg-white p-s3 no-underline outline-offset-2 hover:underline">
      <span className="flex items-start justify-between gap-s2">
        <span className="sf-h4">{avecSpot ? s.spot_nom ?? s.spot_id : dateCourte(s.date)}</span>
        {s.statut === "non_verifiee" && <span className="sf-pill shrink-0 bg-sky px-s2 py-[2px] sf-micro font-bold">non vérifiée</span>}
      </span>
      <span className="sf-small mt-1 block font-normal text-navy/70">
        {[avecSpot && dateCourte(s.date), duree(s.duree_min), s.discipline && DISCIPLINES[s.discipline], s.pseudo].filter(Boolean).join(" · ")}
      </span>
      {pollution.length > 0 && <span className="sf-caption mt-s2 block">Signalé : {pollution.join(", ").toLowerCase()}</span>}
    </Link>
  );
}
