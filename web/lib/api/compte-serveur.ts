// Compte de la requête en cours, pour le RENDU SERVEUR de Next (pages gardées /admin/**, /compte).
// Lit les cookies reçus par Next et appelle GET {SURF_INTERNAL_URL}/api/compte/moi en les transmettant
// (en-tête Cookie), avec X-Surf-Interne comme serveur.ts. Lecture seule : jamais d'écriture d'ici.
// À appeler sous un <Suspense> (cookies() est une donnée par requête, cacheComponents est actif).
import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { ApiIndisponible } from "./serveur";
import type { Compte as CompteApi } from "./types";

export type Compte = { id: string; pseudo: string; role: "surfeur" | "equipe" | "admin"; cree_le: string };

const BASE = process.env.SURF_INTERNAL_URL || (process.env.NODE_ENV === "production" ? "http://surf-api:3000" : "http://localhost:3001");
const JETON = () => process.env.SURF_INTERNAL_TOKEN || "";

/**
 * Compte connecté, ou null (pas de cookie, session expirée : 401).
 * Lève ApiIndisponible si l'API ne répond pas (la page d'erreur s'affiche, plutôt qu'une fausse déconnexion).
 * Dédupliqué par requête (layout et page peuvent l'appeler tous les deux).
 */
export const compteCourant = cache(async (): Promise<Compte | null> => {
  const jar = await cookies();
  if (!jar.get("surf_session")) return null; // pas de session : inutile de déranger l'API
  const entete = jar.getAll().map((c) => `${c.name}=${encodeURIComponent(c.value)}`).join("; ");
  let r: Response;
  try {
    r = await fetch(`${BASE}/api/compte/moi`, {
      headers: { Cookie: entete, ...(JETON() ? { "X-Surf-Interne": JETON() } : {}) },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
  } catch (e) {
    throw new ApiIndisponible(`API injoignable (${BASE}) : ${(e as Error).message}`);
  }
  if (r.status === 401 || r.status === 403) return null;
  if (!r.ok) throw new ApiIndisponible(`L'API a répondu ${r.status} sur /api/compte/moi`);
  const { compte } = (await r.json()) as { compte: CompteApi };
  return compte ?? null;
});
