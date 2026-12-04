import Link from "next/link";
import type { Metadata } from "next";
import { T } from "@/components/i18n/T";

export const metadata: Metadata = { title: "Page introuvable" };

export default function PageIntrouvable() {
  return (
    <div className="sf-container max-w-2xl space-y-s4 py-s7">
      <p className="sf-caption uppercase text-accent"><T k="404.surtitre" /></p>
      <h1 className="sf-h1"><T k="404.titre" /></h1>
      <p className="sf-texte"><T k="404.texte" /></p>
      <div className="flex flex-wrap gap-s3">
        <Link href="/" className="sf-btn sf-btn--a11y"><T k="404.accueil" /></Link>
        <Link href="/spots" className="sf-btn sf-btn--ghost"><T k="404.spots" /></Link>
      </div>
    </div>
  );
}
