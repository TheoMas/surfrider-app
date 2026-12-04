import { Suspense } from "react";
import type { Metadata } from "next";
import { AccesReserve, RedirigerConnexion } from "@/components/admin/Acces";
import { SousNav } from "@/components/admin/SousNav";
import { T } from "@/components/i18n/T";
import { compteCourant } from "@/lib/api/compte-serveur";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * Garde de TOUT /admin/** (contrat, section 4) : rôle équipe ou admin.
 * Anonyme → /connexion?retour=<page> ; surfeur → « Accès réservé à l'équipe ». Les pages filles ne sont
 * rendues qu'après ce contrôle. L'API contrôle de toute façon chaque appel (cookie de session).
 */
export default function LayoutAdmin({ children }: LayoutProps<"/admin">) {
  return (
    <div className="sf-container space-y-s5 py-s6">
      <Suspense fallback={<p className="sf-small" role="status"><T k="admin.chargement" /></p>}>
        <Garde>{children}</Garde>
      </Suspense>
    </div>
  );
}

async function Garde({ children }: { children: React.ReactNode }) {
  const compte = await compteCourant();
  if (!compte) return <RedirigerConnexion />;
  if (compte.role !== "equipe" && compte.role !== "admin") return <AccesReserve niveau="equipe" />;
  return (
    <>
      <div className="space-y-s2">
        <p className="sf-caption uppercase text-accent"><T k="admin.titre" /></p>
        <SousNav admin={compte.role === "admin"} />
      </div>
      {children}
    </>
  );
}
