"use client";
import { useEffect } from "react";
import Link from "next/link";
import { T } from "@/components/i18n/T";

export default function Erreur({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <div className="sf-container max-w-2xl space-y-s4 py-s7">
      <h1 className="sf-h1"><T k="erreur.titre" /></h1>
      <p className="sf-texte"><T k="erreur.texte" /></p>
      <div className="flex flex-wrap gap-s3">
        <button type="button" onClick={reset} className="sf-btn sf-btn--a11y"><T k="erreur.reessayer" /></button>
        <Link href="/" className="sf-btn sf-btn--ghost"><T k="erreur.accueil" /></Link>
      </div>
    </div>
  );
}
