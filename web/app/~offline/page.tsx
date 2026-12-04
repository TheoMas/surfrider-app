import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Hors ligne" };

/** Page de repli quand une page n'est pas en cache et que le réseau manque. */
export default function HorsLigne() {
  return (
    <div className="sf-container max-w-2xl space-y-s4 py-s7">
      <h1 className="sf-h1">Pas de réseau</h1>
      <p className="sf-texte">
        Cette page n&apos;est pas disponible hors ligne. Vous pouvez quand même raconter votre session : la fiche est
        préparée dans le téléphone et partira toute seule au retour du réseau.
      </p>
      <Link href="/session/nouvelle" className="sf-btn sf-btn--a11y">Nouvelle session</Link>
    </div>
  );
}
