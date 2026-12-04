import type { Metadata } from "next";
import Link from "next/link";
import { T } from "@/components/i18n/T";

export const metadata: Metadata = { title: "Hors ligne" };

/** Page de repli quand une page n'est pas en cache et que le réseau manque. */
export default function HorsLigne() {
  return (
    <div className="sf-container max-w-2xl space-y-s4 py-s7">
      <h1 className="sf-h1"><T k="offline.titre" /></h1>
      <p className="sf-texte"><T k="offline.texte" /></p>
      <Link href="/session/nouvelle" className="sf-btn sf-btn--a11y"><T k="offline.bouton" /></Link>
    </div>
  );
}
