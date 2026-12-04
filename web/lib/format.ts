// Formats d'affichage partagés (français, fuseau de Paris).
export const dateLongue = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const dateCourte = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
export const duree = (min: number | null | undefined) => (min == null ? "—" : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? String(min % 60).padStart(2, "0") : ""}`);
export const aujourdhui = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

export const PRODUITS: Record<string, string> = {
  aucun: "Aucun", creme_solaire: "Crème solaire", parfum_deodorant: "Parfum, déodorant", creme_hydratante: "Crème hydratante",
  maquillage: "Maquillage", essence: "Essence", cigarette: "Cigarette", engrais_pesticides: "Engrais, pesticides", peintures: "Peintures", autre: "Autre",
};
export const POLLUTIONS: Record<string, string> = {
  dechets: "Déchets", eau_trouble: "Eau trouble", odeur: "Odeur", mousse_ou_irisation: "Mousse ou irisation",
};
export const DISCIPLINES: Record<string, string> = {
  surf: "Surf", bodyboard: "Bodyboard", longboard: "Longboard", kitesurf: "Kitesurf", windsurf: "Windsurf",
  wingfoil: "Wingfoil", paddle: "Paddle", natation: "Natation", plongee: "Plongée", autre: "Autre",
};
