// Client de l'API pour le NAVIGATEUR : même origine en production (NPM envoie /api/fiches et /api/ia
// vers DocAgent). En développement, NEXT_PUBLIC_API_BASE=http://localhost:3001 (DocAgent autorise
// alors le CORS depuis localhost:3000 seulement). Les écritures partent d'ici, avec l'IP réelle du
// visiteur : Next n'écrit jamais de fiche côté serveur.
import type { Brouillon, NouvelleSession, Session, Spot, SpotDetail, Stats } from "./types";

const BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";

/** Erreur de l'API avec un message lisible par le surfeur (limite atteinte, fiche invalide…). */
export class ErreurApi extends Error {
  constructor(message: string, public status: number, public details: string[] = [], public reessayerDansS?: number) {
    super(message);
  }
}

async function appel<T>(chemin: string, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${BASE}${chemin}`, { ...init, headers: { ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers } });
  } catch {
    throw new ErreurApi("Pas de connexion au serveur.", 0);
  }
  if (r.status === 204) return undefined as T;
  const corps = await r.json().catch(() => ({}));
  if (!r.ok) {
    const apres = Number(r.headers.get("retry-after")) || undefined;
    throw new ErreurApi(corps.error || `Erreur ${r.status}`, r.status, corps.details ?? [], apres);
  }
  return corps as T;
}

const q = (params: Record<string, string | number | undefined>) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : "";
};

export const api = {
  spots: (pos?: { lat: number; lon: number }) => appel<Spot[]>(`/api/fiches/spots${q({ lat: pos?.lat, lon: pos?.lon })}`),
  spot: (id: string) => appel<SpotDetail>(`/api/fiches/spots/${encodeURIComponent(id)}`),
  sessions: (opts: { spot?: string; limit?: number } = {}) => appel<Session[]>(`/api/fiches/sessions${q(opts)}`),
  session: (id: string) => appel<Session>(`/api/fiches/sessions/${encodeURIComponent(id)}`),
  stats: () => appel<Stats>("/api/fiches/stats"),

  /** « Mes sessions » : l'identifiant de l'appareil va dans l'URL ET dans l'en-tête X-Appareil. */
  mesSessions: (appareil: string) =>
    appel<Session[]>(`/api/fiches/sessions${q({ appareil })}`, { headers: { "X-Appareil": appareil } }),

  /** Enregistre une fiche. Idempotente par client_uuid : la file hors ligne peut la renvoyer sans doublon. */
  creerSession: (fiche: NouvelleSession) => appel<Session>("/api/fiches/sessions", { method: "POST", body: JSON.stringify(fiche) }),

  /** Symptômes (données de santé) : seulement par l'appareil créateur, avec consentement explicite. */
  declarerSymptomes: (id: string, appareil: string, s: { otite?: boolean; gastro?: boolean; irritation?: boolean; autre?: string | null }) =>
    appel<void>(`/api/fiches/sessions/${encodeURIComponent(id)}/symptomes`, {
      method: "POST", headers: { "X-Appareil": appareil }, body: JSON.stringify({ consentement: true, ...s }),
    }),

  /** Récit libre → brouillon de fiche + questions de relance. N'enregistre rien. */
  remplirFiche: (text: string, opts: { aujourdhui?: string; fichePrecedente?: Brouillon["fiche"] } = {}) =>
    appel<Brouillon>("/api/ia/surf/session", { method: "POST", body: JSON.stringify({ text, ...opts }) }),

  /** Export CSV (jeton admin, saisi dans /admin) : renvoie le texte du fichier. */
  exportCsv: async (jetonAdmin: string, inclureNonVerifiees = false) => {
    const r = await fetch(`${BASE}/api/fiches/export.csv${inclureNonVerifiees ? "?inclure=non_verifiees" : ""}`, { headers: { "X-DocAgent-Admin": jetonAdmin } });
    if (!r.ok) throw new ErreurApi(r.status === 403 ? "Jeton admin refusé." : `Erreur ${r.status}`, r.status);
    return r.text();
  },
};
