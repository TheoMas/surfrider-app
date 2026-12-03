"use client";
// Spot le plus proche : la position reste dans le navigateur, seule la requête de tri part vers l'API.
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
    <section aria-labelledby="spot-proche" className="rounded-surf border border-ligne bg-surface p-4">
      <h2 id="spot-proche" className="mb-3 text-lg font-semibold">Votre spot</h2>
      {etat.kind === "trouve" ? (
        <div className="space-y-3">
          <p>
            <Link href={`/spots/${etat.spot.id}`} className="font-medium underline">{etat.spot.nom}</Link>
            <span className="text-texte-doux"> · {etat.spot.ville} · {etat.spot.distance_km} km</span>
          </p>
          <ConditionsSpot conditions={etat.spot.conditions} />
        </div>
      ) : (
        <div className="space-y-2">
          <button
            type="button"
            onClick={localiser}
            disabled={etat.kind === "recherche"}
            className="min-h-11 rounded-surf border border-ligne px-4 text-sm disabled:opacity-60"
          >
            {etat.kind === "recherche" ? "Recherche…" : "Trouver le spot le plus proche"}
          </button>
          {etat.kind === "erreur" && <p role="alert" className="text-sm text-alerte">{etat.message}</p>}
        </div>
      )}
      <Link href="/session/nouvelle" className="mt-4 flex min-h-11 items-center justify-center rounded-surf bg-accent px-4 font-medium text-accent-texte">
        Nouvelle session
      </Link>
    </section>
  );
}
