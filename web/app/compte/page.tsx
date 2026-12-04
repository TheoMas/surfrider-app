import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { EspaceCompte } from "@/components/compte/EspaceCompte";
import { T } from "@/components/i18n/T";
import { compteCourant } from "@/lib/api/compte-serveur";

export const metadata: Metadata = { title: "Mon compte", robots: { index: false, follow: false } };

export default function PageCompte() {
  return (
    <div className="sf-container max-w-3xl py-s6">
      <Suspense fallback={<p className="sf-small"><T k="compte.chargement" /></p>}>
        <Contenu />
      </Suspense>
    </div>
  );
}

/** Lit le compte de la requête (cookie) : anonyme → page de connexion, qui ramène ici. */
async function Contenu() {
  const compte = await compteCourant();
  if (!compte) redirect("/connexion?retour=%2Fcompte");
  return <EspaceCompte compte={compte} />;
}
