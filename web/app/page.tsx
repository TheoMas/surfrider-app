import { Suspense } from "react";
import Link from "next/link";
import { SpotProche } from "@/components/SpotProche";
import * as serveur from "@/lib/api/serveur";

export default function Accueil() {
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h1 className="text-2xl font-semibold">Racontez votre session</h1>
        <p className="text-texte-doux">
          Temps passé dans l&apos;eau, fréquentation, pollution observée : chaque fiche aide Surfrider à suivre la qualité de
          l&apos;eau des spots toute l&apos;année, pas seulement l&apos;été.
        </p>
      </section>

      <SpotProche />

      <section aria-labelledby="tous-les-spots" className="space-y-3">
        <h2 id="tous-les-spots" className="text-lg font-semibold">Les spots</h2>
        <Suspense fallback={<p className="text-sm text-texte-doux">Chargement des spots…</p>}>
          <ListeSpots />
        </Suspense>
      </section>
    </div>
  );
}

/** Lu à chaque requête (pas de cache) : sessions du mois et conditions bougent en continu. */
async function ListeSpots() {
  let spots;
  try {
    spots = await serveur.spots();
  } catch {
    return <p role="alert" className="text-sm text-alerte">Les spots sont momentanément indisponibles.</p>;
  }
  return (
    <ul className="divide-y divide-ligne rounded-surf border border-ligne">
      {spots.map((s) => (
        <li key={s.id}>
          <Link href={`/spots/${s.id}`} className="flex min-h-11 items-center justify-between gap-3 px-4 py-2">
            <span>
              <span className="font-medium">{s.nom}</span> <span className="text-texte-doux">· {s.ville}</span>
            </span>
            <span className="shrink-0 text-sm text-texte-doux">
              {s.conditions?.houle?.hauteur_m != null ? `${s.conditions.houle.hauteur_m} m` : "—"}
              {s.sessions_du_mois > 0 && ` · ${s.sessions_du_mois} session${s.sessions_du_mois > 1 ? "s" : ""} ce mois`}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
