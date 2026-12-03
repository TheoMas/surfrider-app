"use client";
import { useEffect } from "react";
import Link from "next/link";

export default function Erreur({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <div className="sf-container max-w-2xl space-y-s4 py-s7">
      <h1 className="sf-h1">Petit raté</h1>
      <p className="sf-texte">Quelque chose n&apos;a pas fonctionné. Vos fiches en attente sont toujours dans le téléphone.</p>
      <div className="flex flex-wrap gap-s3">
        <button type="button" onClick={reset} className="sf-btn sf-btn--a11y">Réessayer</button>
        <Link href="/" className="sf-btn sf-btn--ghost">Accueil</Link>
      </div>
    </div>
  );
}
