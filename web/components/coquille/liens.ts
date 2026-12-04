// Navigation de l'en-tête. `equipe: true` : lien visible seulement pour les comptes équipe et admin
// (l'accès réel est gardé par app/admin/layout.tsx et par l'API).
export const NAVIGATION: ReadonlyArray<{ href: string; libelle: string; equipe?: boolean }> = [
  { href: "/spots", libelle: "Spots" },
  { href: "/sessions", libelle: "Mes sessions" },
  { href: "/verifier", libelle: "Info ou intox" },
  { href: "/assistant", libelle: "Assistant" },
  { href: "/admin/documents", libelle: "Vérifier un document", equipe: true },
  { href: "/admin", libelle: "Espace équipe", equipe: true },
];

/** Clé localStorage du thème. */
export const CLE_THEME = "sf-theme";

/**
 * Script anti-flash, exécuté dans <head> avant le premier rendu : thème enregistré, sinon celui du système.
 */
export const SCRIPT_THEME = `(()=>{let t;try{t=localStorage.getItem("${CLE_THEME}")}catch{}if(t!=="dark"&&t!=="light")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t})()`;
