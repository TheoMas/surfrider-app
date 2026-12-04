"use client";
// Garde de l'espace équipe, côté navigateur : redirection vers la connexion (avec l'adresse exacte de retour)
// et page « accès réservé ». La décision est prise côté serveur (app/admin/layout.tsx) ; l'API contrôle de
// toute façon chaque appel.
import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { T } from "@/components/i18n/T";

/** Anonyme : on part vers /connexion?retour=<page demandée>. Lien de secours si le script ne tourne pas. */
export function RedirigerConnexion() {
  const router = useRouter();
  const chemin = usePathname();
  const cible = `/connexion?retour=${encodeURIComponent(chemin || "/admin")}`;
  useEffect(() => {
    const ici = window.location.pathname + window.location.search;
    router.replace(`/connexion?retour=${encodeURIComponent(ici)}`);
  }, [router]);
  return (
    <div className="space-y-s3" role="status">
      <p className="sf-texte"><T k="admin.redirection" /></p>
      <Link href={cible} className="sf-btn"><T k="admin.seConnecter" /></Link>
    </div>
  );
}

/** Connecté, mais sans le rôle demandé. */
export function AccesReserve({ niveau }: { niveau: "equipe" | "admin" }) {
  return (
    <section aria-labelledby="acces-reserve" className="max-w-2xl space-y-s3">
      <h1 id="acces-reserve" className="sf-h2"><T k={niveau === "admin" ? "admin.reserveAdmin.titre" : "admin.reserve.titre"} /></h1>
      <p className="sf-texte"><T k={niveau === "admin" ? "admin.reserveAdmin.texte" : "admin.reserve.texte"} /></p>
      <p className="flex flex-wrap gap-s3">
        <Link href={niveau === "admin" ? "/admin" : "/"} className="sf-btn sf-btn--ghost">
          <T k={niveau === "admin" ? "admin.reserveAdmin.retour" : "admin.reserve.accueil"} />
        </Link>
        <Link href="/compte" className="sf-small inline-flex min-h-11 items-center"><T k="admin.reserve.compte" /></Link>
      </p>
    </section>
  );
}
