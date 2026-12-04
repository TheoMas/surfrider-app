// Traductions de l'interface : un fichier par langue (fr.ts, en.ts). La langue est un choix du visiteur,
// gardé dans le téléphone (localStorage « sf-langue »), comme le thème : pas de préfixe dans l'URL, et tout
// fonctionne hors ligne. Langue par défaut : celle du navigateur (français s'il est francophone, sinon anglais).
import { fr, type Cle } from "./fr";
import { en } from "./en";

export type Langue = "fr" | "en";
export type { Cle };
export const TEXTES: Record<Langue, Record<Cle, string>> = { fr, en };
export const CLE_LANGUE = "sf-langue";

/** Texte d'une clé dans une langue, avec ses valeurs {x} remplacées. */
export function texte(langue: Langue, cle: Cle, valeurs?: Record<string, string | number>) {
  let t: string = TEXTES[langue][cle] ?? TEXTES.fr[cle] ?? cle;
  if (valeurs) for (const [k, v] of Object.entries(valeurs)) t = t.replaceAll(`{${k}}`, String(v));
  return t;
}

/**
 * Script exécuté dans <head> avant le premier rendu : langue enregistrée, sinon celle du navigateur.
 * Il pose data-lang (qui choisit, en CSS, les textes affichés) et l'attribut lang du document.
 */
export const SCRIPT_LANGUE = `(()=>{let l;try{l=localStorage.getItem("${CLE_LANGUE}")}catch{}if(l!=="fr"&&l!=="en")l=/^fr\\b/i.test((navigator.languages&&navigator.languages[0])||navigator.language||"fr")?"fr":"en";document.documentElement.dataset.lang=l;document.documentElement.lang=l})()`;

// Formats selon la langue (dates, nombres) ; le français reprend le module partagé avec DocAgent.
const enDate = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)) : null;
};
export const dateCourteEn = (iso: string) => enDate(iso)?.toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }) ?? "—";
export const dateLongueEn = (iso: string) => enDate(iso)?.toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" }) ?? "—";
/** « 1,5 m » → « 1.5 m » : seule la virgule décimale change. */
export const pointDecimal = (s: string) => s.replace(/(\d),(\d)/g, "$1.$2");

/** Libellé d'une clé de liste (pollution, discipline, produit, symptome, qualite, statut), ou la clé elle-même. */
export function libelleL(langue: Langue, type: "pollution" | "discipline" | "produit" | "symptome" | "qualite" | "statut", cle: string | null | undefined) {
  if (!cle) return "—";
  const k = `${type}.${cle}` as Cle;
  return k in TEXTES.fr ? texte(langue, k) : cle;
}
