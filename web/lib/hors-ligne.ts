// Fiche remplie SANS réseau ni modèle, dans le téléphone : on réutilise exactement les heuristiques
// de DocAgent (docagent/src/surf-heuristiques.js, module pur sans dépendance). Même résultat que le
// mode dégradé du serveur (défi Frugal AI : fonctionnement hors connexion).
import { ficheHorsLigne as calculer } from "../../docagent/src/surf-heuristiques.js";
import type { Brouillon } from "./api/types";

export function ficheHorsLigne(text: string, fichePrecedente?: Brouillon["fiche"]): Brouillon {
  const aujourdhui = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }); // AAAA-MM-JJ
  const debut = performance.now();
  const r = calculer({ text, aujourdhui, fichePrecedente }) as Omit<Brouillon, "run">;
  return { ...r, run: { mode: "dégradé", reason: "hors ligne : fiche préparée dans le téléphone", ms: Math.round(performance.now() - debut) } };
}
