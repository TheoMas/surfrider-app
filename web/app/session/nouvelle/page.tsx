import { Suspense } from "react";
import type { Metadata } from "next";
import { Saisie } from "@/components/saisie/Saisie";

export const metadata: Metadata = {
  title: "Nouvelle session",
  description: "Racontez votre session de surf : l'appli en fait une fiche pour Surfrider, même sans réseau sur la plage.",
};

export default function NouvelleSession({ searchParams }: PageProps<"/session/nouvelle">) {
  return (
    <div className="sf-container max-w-3xl py-s6">
      <h1 className="sf-h1 mb-s5">Nouvelle session</h1>
      <Suspense fallback={<p className="sf-small">Chargement…</p>}>
        <AvecSpot searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function AvecSpot({ searchParams }: { searchParams: PageProps<"/session/nouvelle">["searchParams"] }) {
  const { spot } = await searchParams;
  return <Saisie spotInitial={typeof spot === "string" ? spot : undefined} />;
}
