// Liste des spots gardée dans le navigateur : la saisie hors ligne peut proposer les spots et retrouver
// celui que le récit nomme (« aux Cavaliers à Anglet ») sans réseau.
"use client";
import { api } from "./api/navigateur";
import type { Spot } from "./api/types";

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

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/^(la |le |les |l')/, "").trim();

/** Spot connu le plus probable pour un nom et une ville tirés du récit, ou null. */
export function trouverSpot(spots: Spot[], nom: string | null, ville: string | null): Spot | null {
  if (!nom && !ville) return null;
  const n = nom ? norm(nom) : "", v = ville ? norm(ville) : "";
  let meilleur: Spot | null = null, score = 0;
  for (const s of spots) {
    const sn = norm(s.nom), sv = norm(s.ville);
    let p = 0;
    if (n && (sn === n || sn.includes(n) || n.includes(sn))) p += 3;
    if (v && (sv === v || sv.includes(v) || v.includes(sv))) p += 1;
    if (!n && v && sv.includes(v)) p += 1;
    if (p > score) {
      meilleur = s;
      score = p;
    }
  }
  return score >= 3 || (score >= 1 && !nom) ? meilleur : null;
}
