"use client";
// Refus d'une route IA (429 limite atteinte, 503 modèles occupés, 413 texte trop long…) : message visible,
// avec le délai du Retry-After décompté en direct. Le bouton qui relance est bloqué pendant ce délai.
import { useEffect, useState } from "react";
import { delaiLisible, ErreurApi } from "@/lib/api/navigateur";

/** Erreur à afficher + fin du blocage (horodatage ms), à partir d'une exception. */
export function lireErreur(e: unknown): { message: string; jusqua: number | null } {
  if (e instanceof ErreurApi) {
    const details = e.details?.length ? ` (${e.details.join(" · ")})` : "";
    const message = e.status === 0 ? `${e.message} Vérifiez votre connexion, puis réessayez.` : `${e.message}${e.status === 400 ? details : ""}`;
    return { message, jusqua: e.reessayerDansS && (e.status === 429 || e.status === 503) ? Date.now() + e.reessayerDansS * 1000 : null };
  }
  return { message: "Une erreur inattendue est survenue. Réessayez.", jusqua: null };
}

/** Secondes restantes avant la fin du blocage (0 si libre). Se met à jour chaque seconde. */
export function useAttente(jusqua: number | null) {
  const [reste, setReste] = useState(0);
  useEffect(() => {
    if (!jusqua) return;
    const tic = () => setReste(Math.max(0, Math.ceil((jusqua - Date.now()) / 1000)));
    tic();
    const t = setInterval(tic, 1000);
    return () => clearInterval(t);
  }, [jusqua]);
  return jusqua ? reste : 0;
}

export function ErreurIa({ message, reste }: { message: string; reste: number }) {
  return (
    <div role="alert" className="rounded-btn border-l-4 border-erreur bg-mist p-s3">
      <p className="sf-small font-bold text-erreur">{message}</p>
      {reste > 0 && <p className="sf-micro mt-1">Nouvel essai possible dans {delaiLisible(reste)}.</p>}
    </div>
  );
}
