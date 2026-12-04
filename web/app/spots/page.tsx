import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CarteSpots } from "@/components/spots/CarteSpots";
import * as serveur from "@/lib/api/serveur";
import { houle } from "@/lib/format";
import { Bi, T } from "@/components/i18n/T";
import { libelleL, pointDecimal } from "@/lib/i18n";

export const metadata: Metadata = {
  title: "Les spots",
  description: "Les spots suivis de la côte basque et landaise : houle du moment, qualité officielle de l'eau, sessions du mois.",
};

export default function PageSpots() {
  return (
    <>
      <div className="sf-container py-s6">
        <h1 className="sf-h1 mb-s4"><T k="spots.titre" /></h1>
        <p className="sf-texte mb-s5"><T k="spots.intro" /></p>
        <Suspense fallback={<div className="sf-arch h-[420px] w-full bg-badge sm:h-[520px]" aria-hidden />}>
          <Carte />
        </Suspense>
      </div>
      <section aria-labelledby="liste" className="bg-mist py-s6">
        <div className="sf-container">
          <h2 id="liste" className="sf-h2 mb-s4"><T k="spots.tous" /></h2>
          <Suspense fallback={<p className="sf-small"><T k="spots.chargement" /></p>}>
            <Tableau />
          </Suspense>
        </div>
      </section>
    </>
  );
}

async function Carte() {
  const spots = await serveur.spots().catch(() => []);
  return <CarteSpots spots={spots} />;
}

async function Tableau() {
  const spots = await serveur.spots().catch(() => null);
  if (!spots) return <p role="alert" className="sf-small font-bold"><T k="spots.indispo" /></p>;
  return (
    <div className="overflow-x-auto rounded-btn bg-surface">
      <table className="w-full min-w-[560px] text-left sf-small">
        <caption className="sr-only"><T k="spots.caption" /></caption>
        <thead className="border-b border-bordure sf-caption uppercase">
          <tr>
            <th scope="col" className="p-s2"><T k="spots.colSpot" /></th>
            <th scope="col" className="p-s2"><T k="spots.colVille" /></th>
            <th scope="col" className="p-s2"><T k="spots.colHoule" /></th>
            <th scope="col" className="p-s2"><T k="spots.colQualite" /></th>
            <th scope="col" className="p-s2 text-right"><T k="spots.colSessions" /></th>
          </tr>
        </thead>
        <tbody>
          {spots.map((s) => (
            <tr key={s.id} className="border-b border-bordure last:border-0">
              <th scope="row" className="p-s2"><Link href={`/spots/${s.id}`}>{s.nom}</Link></th>
              <td className="p-s2">{s.ville}</td>
              <td className="p-s2">{(() => { const h = houle(s.conditions?.houle?.hauteur_m, s.conditions?.houle?.periode_s); return <Bi fr={h} en={pointDecimal(h)} />; })()}</td>
              <td className="p-s2">{s.qualite_officielle ? <Bi fr={libelleL("fr", "qualite", s.qualite_officielle)} en={libelleL("en", "qualite", s.qualite_officielle)} /> : "—"}</td>
              <td className="p-s2 text-right">{s.sessions_du_mois}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
