import type { Metadata } from "next";
import Link from "next/link";
import { Verifier } from "@/components/verifier/Verifier";

export const metadata: Metadata = {
  title: "Info ou intox",
  description: "Collez un texte sur l'eau, la plage ou la santé : deux modèles notent sa fiabilité critère par critère, avec une marge d'incertitude.",
};

export default function PageVerifier() {
  return (
    <div className="sf-container max-w-4xl py-s6">
      <h1 className="sf-h1 mb-s3">Info ou intox</h1>
      <p className="sf-texte mb-s5">
        Collez un texte : deux modèles notent ses sources, sa précision, son ton, sa nuance et sa cohérence, chacun de
        son côté. Vous obtenez un score, le détail par critère et la marge d&apos;incertitude. Rien n&apos;est enregistré.{" "}
        <Link href="/methode#info-ou-intox">Comment le score est calculé, et ses limites</Link>.
      </p>
      <Verifier />
    </div>
  );
}
