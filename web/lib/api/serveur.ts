// Client de l'API pour le RENDU SERVEUR de Next : appelle DocAgent directement sur le réseau
// caddy_private (http://docagent:3000), sans passer par NPM. Ces lectures sont signées par
// l'en-tête X-Surf-Interne : DocAgent les exempte des limites par IP (GET seulement, jamais une écriture).
import "server-only";
import type { Session, Spot, SpotDetail, Stats } from "./types";

const BASE = process.env.DOCAGENT_INTERNAL_URL || (process.env.NODE_ENV === "production" ? "http://docagent:3000" : "http://localhost:3001");
const JETON = () => process.env.SURF_INTERNAL_TOKEN || "";

export class ApiIndisponible extends Error {}

async function lire<T>(chemin: string): Promise<T | null> {
  let r: Response;
  try {
    r = await fetch(`${BASE}${chemin}`, {
      headers: JETON() ? { "X-Surf-Interne": JETON() } : {},
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
  } catch (e) {
    throw new ApiIndisponible(`DocAgent injoignable (${BASE}) : ${(e as Error).message}`);
  }
  if (r.status === 404) return null;
  if (!r.ok) throw new ApiIndisponible(`DocAgent a répondu ${r.status} sur ${chemin}`);
  return (await r.json()) as T;
}

const q = (params: Record<string, string | number | undefined>) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : "";
};

export const spots = (pos?: { lat: number; lon: number }) => lire<Spot[]>(`/api/fiches/spots${q({ lat: pos?.lat, lon: pos?.lon })}`).then((r) => r ?? []);
export const spot = (id: string) => lire<SpotDetail>(`/api/fiches/spots/${encodeURIComponent(id)}`);
export const sessions = (opts: { spot?: string; limit?: number } = {}) => lire<Session[]>(`/api/fiches/sessions${q(opts)}`).then((r) => r ?? []);
export const session = (id: string) => lire<Session>(`/api/fiches/sessions/${encodeURIComponent(id)}`);
export const stats = () => lire<Stats>("/api/fiches/stats");

/** Nom d'un spot pour le titre de page (mis en cache : il ne change pas). null si inconnu ou injoignable. */
export async function nomSpot(id: string): Promise<string | null> {
  "use cache";
  const s = await spot(id); // une panne lève une erreur : elle n'est pas mise en cache
  return s?.nom ?? null;
}

/** Date et spot d'une fiche pour le titre de page (une fiche ne change pas de date). */
export async function enteteSession(id: string): Promise<{ date: string; spot: string } | null> {
  "use cache";
  const s = await session(id);
  return s ? { date: s.date, spot: s.spot_nom ?? s.spot_id } : null;
}
