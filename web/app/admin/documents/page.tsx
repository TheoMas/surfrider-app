// Vérification de documents (DocAgent), réservée à l'équipe : la garde est dans app/admin/layout.tsx.
// Remplace l'ancienne page /docagent servie par l'API (redirection 308 dans next.config.ts).
import type { Metadata } from "next";
import { T } from "@/components/i18n/T";
import { VerifierDocument } from "@/components/documents/VerifierDocument";
import { texte } from "@/lib/i18n";

export const metadata: Metadata = {
  title: { absolute: texte("fr", "documents.meta.titre") },
  description: texte("fr", "documents.meta.description"),
  robots: { index: false, follow: false },
};

export default function PageDocuments() {
  return (
    <>
      <section aria-labelledby="titre-documents" className="sf-container pb-s4 pt-s5">
        <p className="sf-caption mb-s2 text-accent"><T k="documents.surtitre" /></p>
        <h1 id="titre-documents" className="sf-h1 mb-s3 max-w-[14ch]"><T k="documents.titre" /></h1>
        <p className="max-w-[56ch] text-lg text-texte-doux"><T k="documents.intro" /></p>
      </section>
      <VerifierDocument />
    </>
  );
}
