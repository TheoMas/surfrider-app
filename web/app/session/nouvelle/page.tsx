import { Suspense } from "react";
import type { Metadata } from "next";
import { Saisie } from "@/components/saisie/Saisie";
import { T } from "@/components/i18n/T";

export const metadata: Metadata = {
  title: "Nouvelle session",
  description: "Racontez votre session de surf : l'appli en fait une fiche pour Surfrider, même sans réseau sur la plage.",
};

export default function NouvelleSession({ searchParams }: PageProps<"/session/nouvelle">) {
  return (
    <div className="sf-container max-w-3xl py-s6">
      <h1 className="sf-h1 mb-s5"><T k="saisie.titre" /></h1>
      <Suspense fallback={<p className="sf-small"><T k="saisie.chargement" /></p>}>
        <AvecSpot searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function AvecSpot({ searchParams }: { searchParams: PageProps<"/session/nouvelle">["searchParams"] }) {
  const { spot } = await searchParams;
  return <Saisie spotInitial={typeof spot === "string" ? spot : undefined} />;
}
