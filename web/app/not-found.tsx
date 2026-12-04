import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Page introuvable" };

export default function PageIntrouvable() {
  return (
    <div className="sf-container max-w-2xl space-y-s4 py-s7">
      <p className="sf-caption uppercase text-accent">Erreur 404</p>
      <h1 className="sf-h1">Cette vague n&apos;existe pas</h1>
      <p className="sf-texte">La page demandée est introuvable. Elle a peut-être changé d&apos;adresse.</p>
      <div className="flex flex-wrap gap-s3">
        <Link href="/" className="sf-btn sf-btn--a11y">Retour à l&apos;accueil</Link>
        <Link href="/spots" className="sf-btn sf-btn--ghost">Voir les spots</Link>
      </div>
    </div>
  );
}
