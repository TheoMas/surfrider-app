import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CarteSpots } from "@/components/spots/CarteSpots";
import * as serveur from "@/lib/api/serveur";

export const metadata: Metadata = {
  title: "Les spots",
  description: "Les spots suivis de la côte basque et landaise : houle du moment, qualité officielle de l'eau, sessions du mois.",
};

const QUALITE: Record<string, string> = { excellente: "Excellente", bonne: "Bonne", suffisante: "Suffisante", insuffisante: "Insuffisante" };

export default function PageSpots() {
  return (
    <>
      <div className="sf-container py-s6">
        <h1 className="sf-h1 mb-s4">Les spots</h1>
        <p className="sf-texte mb-s5">
          De Hendaye à Mimizan. Les signalements des surfeurs complètent les prélèvements officiels, qui n&apos;ont lieu
          qu&apos;en saison balnéaire.
        </p>
        <Suspense fallback={<div className="sf-arch h-[420px] w-full bg-sky sm:h-[520px]" aria-hidden />}>
          <Carte />
        </Suspense>
      </div>
      <section aria-labelledby="liste" className="bg-mist py-s6">
        <div className="sf-container">
          <h2 id="liste" className="sf-h2 mb-s4">Tous les spots</h2>
          <Suspense fallback={<p className="sf-small">Chargement…</p>}>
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
  if (!spots) return <p role="alert" className="sf-small font-bold">Les spots sont momentanément indisponibles.</p>;
  return (
    <div className="overflow-x-auto rounded-btn bg-white">
      <table className="w-full min-w-[560px] text-left sf-small">
        <caption className="sr-only">Spots, houle du moment, qualité officielle de l&apos;eau et sessions du mois</caption>
        <thead className="border-b border-bordure sf-caption uppercase">
          <tr>
            <th scope="col" className="p-s2">Spot</th>
            <th scope="col" className="p-s2">Ville</th>
            <th scope="col" className="p-s2">Houle</th>
            <th scope="col" className="p-s2">Qualité officielle</th>
            <th scope="col" className="p-s2 text-right">Sessions ce mois</th>
          </tr>
        </thead>
        <tbody>
          {spots.map((s) => (
            <tr key={s.id} className="border-b border-bordure last:border-0">
              <th scope="row" className="p-s2"><Link href={`/spots/${s.id}`}>{s.nom}</Link></th>
              <td className="p-s2">{s.ville}</td>
              <td className="p-s2">{s.conditions?.houle?.hauteur_m != null ? `${s.conditions.houle.hauteur_m} m · ${s.conditions.houle.periode_s ?? "?"} s` : "—"}</td>
              <td className="p-s2">{s.qualite_officielle ? QUALITE[s.qualite_officielle] : "—"}</td>
              <td className="p-s2 text-right">{s.sessions_du_mois}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
