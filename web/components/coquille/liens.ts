// Navigation commune (contrat, règle 4) : la même liste sert l'en-tête du web et celle de /docagent
// (docagent/public/index.html la recopie à la main : gardez les deux alignées).
export const NAVIGATION = [
  { href: "/spots", libelle: "Spots" },
  { href: "/sessions", libelle: "Mes sessions" },
  { href: "/verifier", libelle: "Info ou intox" },
  { href: "/assistant", libelle: "Assistant" },
  { href: "/docagent", libelle: "Vérifier un document" },
] as const;

/** Clé localStorage du thème, partagée avec /docagent. */
export const CLE_THEME = "sf-theme";

/**
 * Script anti-flash, exécuté dans <head> avant le premier rendu : thème enregistré, sinon celui du système.
 * Identique à celui de docagent/public/index.html.
 */
export const SCRIPT_THEME = `(()=>{let t;try{t=localStorage.getItem("${CLE_THEME}")}catch{}if(t!=="dark"&&t!=="light")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t})()`;
