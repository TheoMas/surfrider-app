// Liste des spots gardée dans le navigateur : la saisie hors ligne peut proposer les spots et retrouver
// celui que le récit nomme (« aux Cavaliers à Anglet ») sans réseau.
"use client";
import { api } from "./api/navigateur";
import type { Spot } from "./api/types";
import { trouverSpot as trouverSpotCommun } from "./commun";

const CLE = "surf.spots";

export function spotsEnCache(): Spot[] {
  try {
    return JSON.parse(localStorage.getItem(CLE) || "[]");
  } catch {
    return [];
  }
}

export async function chargerSpots(): Promise<Spot[]> {
  try {
    const spots = await api.spots();
    localStorage.setItem(CLE, JSON.stringify(spots.map((s) => ({ ...s, conditions: null })))); // sans les conditions, vite périmées
    return spots;
  } catch {
    return spotsEnCache();
  }
}

/** Spot connu le plus probable pour un nom et une ville tirés du récit, ou null (même algorithme que le MCP). */
export function trouverSpot(spots: Spot[], nom: string | null, ville: string | null): Spot | null {
  return trouverSpotCommun({ spot: nom, ville }, spots);
}
