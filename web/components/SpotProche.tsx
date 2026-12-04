"use client";
// Spot le plus proche, dans un WavePanel (bloc bleu en demi-pilule collé au bord droit).
// La position reste dans le navigateur : seule la requête de tri part vers l'API.
import { useState } from "react";
import Link from "next/link";
import { api, ErreurApi } from "@/lib/api/navigateur";
import type { Spot } from "@/lib/api/types";
import { ConditionsSpot } from "./ConditionsSpot";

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
            <span className="sf-small font-normal text-white/80"> · {etat.spot.ville} · à {etat.spot.distance_km} km</span>
          </p>
          <ConditionsSpot conditions={etat.spot.conditions} inverse />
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
