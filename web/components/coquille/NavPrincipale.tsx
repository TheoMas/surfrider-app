"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAVIGATION } from "./liens";
import { T } from "@/components/i18n/T";
import { useT } from "@/lib/i18n/client";
import { estEquipe, useCompte } from "@/lib/api/compte";
import type { Cle } from "@/lib/i18n";

/** Liens de l'en-tête ; la page courante porte aria-current="page". */
export function NavPrincipale() {
  return <Liens chemin={usePathname()} />;
}

/** Même navigation sans page courante (repli pendant le rendu statique). */
export function NavStatique() {
  return <Liens chemin={null} />;
}

function Liens({ chemin }: { chemin: string | null }) {
  const t = useT();
  const { compte } = useCompte();
  const equipe = estEquipe(compte);
  const liens = NAVIGATION.filter((l) => !l.equipe || equipe);
  // Lien actif : le plus long préfixe (« /admin/documents » ne rend pas « /admin » actif aussi).
  const actif = chemin === null ? null : liens.map((l) => l.href).filter((h) => chemin === h || chemin.startsWith(`${h}/`)).sort((a, b) => b.length - a.length)[0];
  return (
    <nav className="sf-nav" aria-label={t("nav.aria")}>
      <ul>
        {liens.map(({ href }) => (
          <li key={href}>
            <Link href={href} aria-current={actif === href ? "page" : undefined}><T k={`nav.${href}` as Cle} /></Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
