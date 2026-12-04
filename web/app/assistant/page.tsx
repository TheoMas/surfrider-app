import type { Metadata } from "next";
import { Assistant } from "@/components/assistant/Assistant";

export const metadata: Metadata = {
  title: "Assistant",
  description: "Importez un texte, demandez une correction, un résumé ou une simplification : l'assistant propose des modifications en avant/après, que vous acceptez une à une.",
};

export default function PageAssistant() {
  return (
    <div className="sf-container py-s6">
      <h1 className="sf-h1 mb-s3">Assistant</h1>
      <p className="sf-texte mb-s5">
        Confiez un texte à l&apos;assistant : il répond à vos demandes et propose des modifications, que vous voyez
        en avant/après et acceptez une à une. Rien ne change sans votre accord, et rien n&apos;est gardé sur le serveur.
      </p>
      <Assistant />
    </div>
  );
}
