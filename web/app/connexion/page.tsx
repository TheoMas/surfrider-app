import { Suspense } from "react";
import type { Metadata } from "next";
import { FormConnexion } from "@/components/compte/FormConnexion";
import { T } from "@/components/i18n/T";

export const metadata: Metadata = {
  title: "Se connecter",
  description: "Connectez-vous pour retrouver votre historique de sessions sur tous vos appareils.",
  robots: { index: false, follow: false },
};

export default function PageConnexion() {
  return (
    <div className="sf-container max-w-md space-y-s4 py-s6">
      <header className="space-y-s2">
        <h1 className="sf-h1"><T k="compte.connexion.titre" /></h1>
        <p className="sf-texte text-texte-doux"><T k="compte.connexion.intro" /></p>
      </header>
      {/* useSearchParams (?retour=) : sous Suspense, le reste de la page est statique. */}
      <Suspense fallback={<p className="sf-small"><T k="compte.chargement" /></p>}>
        <FormConnexion />
      </Suspense>
    </div>
  );
}
