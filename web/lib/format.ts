// Formats d'affichage : réexport du module partagé avec DocAgent (virgule décimale, « 1 h 30 », dates fr-FR),
// plus ce qui n'existe que côté web.
export { dateCourte, dateLongue, duree, nombre, houle, libelleStatut, libelle, POLLUTIONS, DISCIPLINES, SYMPTOMES } from "./commun";

export const aujourdhui = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

export const PRODUITS: Record<string, string> = {
  aucun: "Aucun", creme_solaire: "Crème solaire", parfum_deodorant: "Parfum, déodorant", creme_hydratante: "Crème hydratante",
  maquillage: "Maquillage", essence: "Essence", cigarette: "Cigarette", engrais_pesticides: "Engrais, pesticides", peintures: "Peintures", autre: "Autre",
};

/** Heure HH:MM à Paris d'un horodatage ISO. */
export const heureParis = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
