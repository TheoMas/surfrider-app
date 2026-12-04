import { Suspense } from "react";
import Link from "next/link";
import { SpotProche } from "@/components/SpotProche";
import { DernieresSessions, DernieresSessionsSquelette } from "@/components/sessions/DernieresSessions";
import * as serveur from "@/lib/api/serveur";
import { houle } from "@/lib/format";

export default function Accueil() {
  return (
    <>
      {/* Accroche : gros titre Bebas avec beaucoup d'air, un seul bouton bleu fort. */}
      <section className="sf-container py-s6 sm:py-s7">
        <h1 className="sf-h1">
          Racontez votre session.
          <br />
          <span className="text-accent">Protégez le spot.</span>
        </h1>
        <p className="sf-texte mt-s4">
          Temps passé dans l&apos;eau, fréquentation, pollution observée : chaque fiche aide Surfrider à suivre la
          qualité de l&apos;eau des spots toute l&apos;année, pas seulement l&apos;été.
        </p>
        <Link href="/session/nouvelle" className="sf-btn sf-btn--a11y mt-s4">Nouvelle session</Link>
      </section>

      <div className="overflow-x-clip pb-s6">
        <div className="sf-container">
          <SpotProche />
        </div>
      </div>

      <section aria-labelledby="dernieres-sessions" className="bg-mist py-s6 sm:py-s7">
        <div className="sf-container">
          <h2 id="dernieres-sessions" className="sf-h2 mb-s2">Dernières sessions</h2>
          <p className="sf-small mb-s4 text-texte-doux">Toutes les fiches, du site comme des terminaux. Vos fiches sont dans <Link href="/sessions">Mes sessions</Link>.</p>
          <Suspense fallback={<DernieresSessionsSquelette />}>
            <DernieresSessions />
          </Suspense>
        </div>
      </section>

      <section aria-labelledby="tous-les-spots" className="py-s6 sm:py-s7">
        <div className="sf-container">
          <h2 id="tous-les-spots" className="sf-h2 mb-s4">Les spots</h2>
          <Suspense fallback={<p className="sf-small">Chargement des spots…</p>}>
            <ListeSpots />
          </Suspense>
        </div>
      </section>
    </>
  );
}

/** Lu à chaque requête (pas de cache) : sessions du mois et conditions bougent en continu. */
async function ListeSpots() {
  let spots;
  try {
    spots = await serveur.spots();
  } catch {
    return <p role="alert" className="sf-small font-bold">Les spots sont momentanément indisponibles. Réessayez dans quelques instants.</p>;
  }
  return (
    <ul className="grid gap-s3 sm:grid-cols-2 lg:grid-cols-3">
      {spots.map((s) => (
        <li key={s.id} className="rounded-btn border-2 border-bordure bg-surface">
          <Link href={`/spots/${s.id}`} className="block p-s3 no-underline hover:underline">
            <span className="sf-h4 block">{s.nom}</span>
            <span className="sf-small block font-normal text-texte-doux">{s.ville}</span>
            <span className="mt-s2 flex items-center justify-between gap-s2 sf-caption">
              <span className="tabular-nums">Houle {houle(s.conditions?.houle?.hauteur_m, s.conditions?.houle?.periode_s)}</span>
              {s.sessions_du_mois > 0 && (
                <span className="sf-badge">
                  {s.sessions_du_mois} session{s.sessions_du_mois > 1 ? "s" : ""} ce mois
                </span>
              )}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
