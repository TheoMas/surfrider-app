"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAVIGATION } from "./liens";

/** Liens de l'en-tête ; la page courante porte aria-current="page". */
export function NavPrincipale() {
  return <Liens chemin={usePathname()} />;
}

/** Même navigation sans page courante (repli pendant le rendu statique). */
export function NavStatique() {
  return <Liens chemin={null} />;
}

function Liens({ chemin }: { chemin: string | null }) {
  return (
    <nav className="sf-nav" aria-label="Navigation principale">
      <ul>
        {NAVIGATION.map(({ href, libelle }) => {
          const actif = chemin !== null && (chemin === href || chemin.startsWith(`${href}/`));
          const courant = actif ? ("page" as const) : undefined;
          return (
            <li key={href}>
              {/* /docagent est servi par un autre serveur : lien classique, sans préchargement Next. */}
              {href === "/docagent" ? (
                <a href={href} aria-current={courant}>{libelle}</a>
              ) : (
                <Link href={href} aria-current={courant}>{libelle}</Link>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
