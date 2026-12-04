"use client";
// Spot le plus proche, dans un WavePanel (bloc bleu en demi-pilule collé au bord droit).
// La position reste dans le navigateur : seule la requête de tri part vers l'API.
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, ErreurApi } from "@/lib/api/navigateur";
import type { Session, Spot } from "@/lib/api/types";
import { dateCourte, nombre, POLLUTIONS } from "@/lib/format";
import { ConditionsSpot } from "./ConditionsSpot";

/** Pollutions observées d'une fiche (cases cochées, puis « autre » en texte). */
const pollutionsDe = (s: Session) =>
  POLLUTIONS.filter((p) => s.pollution?.[p.cle as keyof typeof s.pollution] === true).map((p) => p.libelle).concat(s.pollution?.autre ? [s.pollution.autre] : []);

/** Dernières pollutions observées sur le spot (3 fiches au plus), lues à la demande. */
function DernieresPollutions({ spotId }: { spotId: string }) {
  const [fiches, setFiches] = useState<Session[] | null | "erreur">(null);
  useEffect(() => {
    let actif = true;
    api
      .spot(spotId)
      .then((d) => actif && setFiches(d.dernieres_sessions.filter((x) => pollutionsDe(x).length > 0).slice(0, 3)))
      .catch(() => actif && setFiches("erreur"));
    return () => { actif = false; };
  }, [spotId]);
  return (
    <div className="space-y-s2">
      <h3 className="sf-caption uppercase text-white/80">Dernières pollutions observées</h3>
      {fiches === null && <p className="sf-small text-white/80">Chargement…</p>}
      {fiches === "erreur" && <p className="sf-small text-white/90">Indisponibles pour l&apos;instant.</p>}
      {Array.isArray(fiches) && fiches.length === 0 && <p className="sf-small text-white/90">Rien de signalé dans les dernières sessions.</p>}
      {Array.isArray(fiches) && fiches.length > 0 && (
        <ul className="space-y-1 sf-small">
          {fiches.map((x) => (
            <li key={x.id}>
              <Link href={`/sessions/${x.id}`} className="inline-flex min-h-11 items-center text-white underline">
                {dateCourte(x.date)} : {pollutionsDe(x).join(", ").toLowerCase()}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Etat = { kind: "repos" } | { kind: "recherche" } | { kind: "trouve"; spot: Spot } | { kind: "erreur"; message: string };

export function SpotProche() {
  const [etat, setEtat] = useState<Etat>({ kind: "repos" });

  function localiser() {
    if (!("geolocation" in navigator)) return setEtat({ kind: "erreur", message: "La géolocalisation n'est pas disponible sur cet appareil." });
    setEtat({ kind: "recherche" });
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          const [plusProche] = await api.spots({ lat: coords.latitude, lon: coords.longitude });
          setEtat(plusProche ? { kind: "trouve", spot: plusProche } : { kind: "erreur", message: "Aucun spot connu." });
        } catch (e) {
          setEtat({ kind: "erreur", message: e instanceof ErreurApi ? e.message : "Impossible de joindre le serveur." });
        }
      },
      () => setEtat({ kind: "erreur", message: "Position refusée : choisissez votre spot dans la liste." }),
      { timeout: 10_000, maximumAge: 300_000 },
    );
  }

  return (
    <section aria-labelledby="spot-proche" className="sf-wave-panel py-s5 pl-s5 pr-[5vw] sm:pl-s6">
      <h2 id="spot-proche" className="sf-h3 mb-s3">Votre spot</h2>
      {etat.kind === "trouve" ? (
        <div className="space-y-s3">
          <p className="sf-h4">
            <Link href={`/spots/${etat.spot.id}`} className="text-white underline">{etat.spot.nom}</Link>
            <span className="sf-small font-normal text-white/80"> · {etat.spot.ville} · à {nombre(etat.spot.distance_km)} km</span>
          </p>
          <ConditionsSpot conditions={etat.spot.conditions} inverse />
          <DernieresPollutions spotId={etat.spot.id} />
        </div>
      ) : (
        <div className="space-y-s2">
          <p className="sf-small text-white/90">Trouvez le spot le plus proche, sa houle et le vent du moment.</p>
          <button type="button" onClick={localiser} disabled={etat.kind === "recherche"} className="sf-btn sf-btn--white">
            {etat.kind === "recherche" ? "Recherche…" : "Trouver mon spot"}
          </button>
          {etat.kind === "erreur" && <p role="alert" className="sf-small font-bold text-white">{etat.message}</p>}
        </div>
      )}
    </section>
  );
}
