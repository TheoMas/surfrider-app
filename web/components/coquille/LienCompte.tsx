"use client";
// À droite de l'en-tête : « Se connecter », ou « Mon compte » (avec le pseudo) une fois connecté.
// Sur petit écran, l'icône seule (nom accessible complet) pour laisser la place à la marque et aux bascules.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCompte } from "@/lib/api/compte";
import { useT } from "@/lib/i18n/client";

export function LienCompte() {
  return <Lien chemin={usePathname()} />;
}

/** Repli pendant le rendu statique (sans adresse de retour). */
export function LienCompteStatique() {
  return <Lien chemin={null} />;
}

function Lien({ chemin }: { chemin: string | null }) {
  const { compte, charge } = useCompte();
  const t = useT();
  const connecte = charge && compte;
  const href = connecte ? "/compte" : chemin && chemin !== "/" && !chemin.startsWith("/connexion") && !chemin.startsWith("/inscription") ? `/connexion?retour=${encodeURIComponent(chemin)}` : "/connexion";
  const libelle = connecte ? t("compte.nav.monCompte") : t("compte.nav.connexion");
  const nom = connecte ? t("compte.nav.aria", { p: compte.pseudo }) : libelle;
  return (
    <Link href={href} className="sf-bascule w-auto min-w-11 gap-s1 px-[10px] no-underline" aria-label={nom} title={nom}
      aria-current={chemin === "/compte" || chemin?.startsWith("/connexion") ? "page" : undefined}>
      {/* Icône Phosphor « user » (regular, MIT), comme les icônes de la bascule de thème. */}
      <svg viewBox="0 0 256 256" width="22" height="22" fill="currentColor" aria-hidden="true" focusable="false"><path d="M230.92,212c-15.23-26.33-38.7-45.21-66.09-54.16a72,72,0,1,0-73.66,0C63.78,166.78,40.31,185.66,25.08,212a8,8,0,1,0,13.85,8c18.84-32.56,52.14-52,89.07-52s70.23,19.44,89.07,52a8,8,0,1,0,13.85-8ZM72,96a56,56,0,1,1,56,56A56.06,56.06,0,0,1,72,96Z"/></svg>
      <span className="sf-caption hidden sm:inline" aria-hidden="true">{libelle}</span>
    </Link>
  );
}
