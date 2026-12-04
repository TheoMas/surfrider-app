import { Suspense } from "react";
import type { Metadata } from "next";
import { AccesReserve } from "@/components/admin/Acces";
import { GestionComptes } from "@/components/admin/GestionComptes";
import { T } from "@/components/i18n/T";
import { compteCourant } from "@/lib/api/compte-serveur";

export const metadata: Metadata = { title: "Comptes", robots: { index: false, follow: false } };

export default function PageComptes() {
  return (
    <Suspense fallback={<p className="sf-small" role="status"><T k="admin.chargement" /></p>}>
      <Contenu />
    </Suspense>
  );
}

/** Le layout a déjà exigé l'équipe ; ici, admin seulement. */
async function Contenu() {
  const compte = await compteCourant();
  if (compte?.role !== "admin") return <AccesReserve niveau="admin" />;
  return (
    <>
      <h1 className="sf-h1"><T k="admin.comptes.titre" /></h1>
      <GestionComptes moi={compte.id} />
    </>
  );
}
