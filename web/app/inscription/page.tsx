import { Suspense } from "react";
import type { Metadata } from "next";
import { FormInscription } from "@/components/compte/FormInscription";
import { T } from "@/components/i18n/T";

export const metadata: Metadata = {
  title: "Créer un compte",
  description: "Un compte facultatif, sans e-mail, pour retrouver vos sessions sur tous vos appareils.",
  robots: { index: false, follow: false },
};

export default function PageInscription() {
  return (
    <div className="sf-container max-w-md space-y-s4 py-s6">
      <header className="space-y-s2">
        <h1 className="sf-h1"><T k="compte.inscription.titre" /></h1>
        <p className="sf-texte text-texte-doux"><T k="compte.inscription.intro" /></p>
      </header>
      <Suspense fallback={<p className="sf-small"><T k="compte.chargement" /></p>}>
        <FormInscription />
      </Suspense>
    </div>
  );
}
