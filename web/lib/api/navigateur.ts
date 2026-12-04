// Client de l'API pour le NAVIGATEUR : même origine en production (NPM envoie /api/fiches et /api/ia
// vers l'API surf-api). En développement, NEXT_PUBLIC_API_BASE=http://localhost:3001 (l'API autorise
// alors le CORS depuis localhost:3000 seulement). Les écritures partent d'ici, avec l'IP réelle du
// visiteur : Next n'écrit jamais de fiche côté serveur.
// Comptes : le cookie de session (surf_session, HttpOnly) part tout seul avec chaque appel, car ils sont sur la
// même origine (credentials "same-origin" par défaut). Plus aucun jeton admin dans le navigateur.
import type { Brouillon, Fiabilite, MessageAgent, NouvelleSession, ReponseAgent, ReponseChat, Session, Spot, SpotDetail, Stats } from "./types";

const BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";

/** Erreur de l'API avec un message lisible par le surfeur (limite atteinte, fiche invalide…). */
export class ErreurApi extends Error {
  /** Code machine renvoyé par l'API (ex. « connexion_requise », « role_insuffisant »), s'il y en a un. */
  code?: string;
  constructor(message: string, public status: number, public details: string[] = [], public reessayerDansS?: number) {
    super(message);
  }
}

/** « dans 2 min », « dans 40 s » : délai du Retry-After, lisible. */
export function delaiLisible(s: number) {
  if (s < 60) return `${s} s`;
  const m = Math.ceil(s / 60);
  return m < 60 ? `${m} min` : `${Math.ceil(m / 60)} h`;
}

/** Message d'erreur au vouvoiement : limites (429) et serveur occupé (503) reformulés ici, avec le délai. */
function messageErreur(status: number, message: string | undefined, apres?: number) {
  const attente = apres ? ` Réessayez dans ${delaiLisible(apres)}.` : " Réessayez dans quelques instants.";
  if (status === 429) return `Trop de demandes depuis votre connexion.${attente}`;
  if (status === 503) return `Les modèles sont occupés.${attente}`;
  if (status === 413) return message || "Texte trop long.";
  return message || `Erreur ${status}`;
}

export async function appel<T>(chemin: string, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${BASE}${chemin}`, { ...init, headers: { ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers } });
  } catch (e) {
    const delai = e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new ErreurApi(delai ? "Le serveur met trop de temps à répondre." : "Pas de connexion au serveur.", 0);
  }
  if (r.status === 204) return undefined as T;
  const corps = await r.json().catch(() => ({}));
  if (!r.ok) {
    const apres = Number(r.headers.get("retry-after")) || undefined;
    const err = new ErreurApi(messageErreur(r.status, corps.error, apres), r.status, corps.details ?? [], apres);
    if (typeof corps.code === "string") err.code = corps.code;
    throw err;
  }
  return corps as T;
}

const q = (params: Record<string, string | number | undefined>) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : "";
};

/** Adresse d'export d'un rapport gardé par l'API (.md ou .json). */
export const urlExportRapport = (id: string, format: "md" | "json") =>
  `${BASE}/api/ia/reports/${encodeURIComponent(id)}/export?format=${format}`;

/** Rapport Surfrider (Markdown) et son identifiant (en-tête X-Rapport-Id) pour l'export. Équipe et admin. */
export async function genererRapport(filtres: { depuis?: string; spots?: string[] }) {
  let r: Response;
  try {
    r = await fetch(`${BASE}/api/ia/rapport`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...filtres, format: "md" }),
    });
  } catch {
    throw new ErreurApi("Pas de connexion au serveur.", 0);
  }
  if (!r.ok) {
    const corps = await r.json().catch(() => ({}));
    const apres = Number(r.headers.get("retry-after")) || undefined;
    throw new ErreurApi(messageErreur(r.status, corps.error, apres), r.status, corps.details ?? [], apres);
  }
  return { texte: await r.text(), id: r.headers.get("x-rapport-id") };
}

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

  /** Symptômes (données de santé) : seulement par l'appareil créateur, avec consentement explicite.
   *  Clés = SYMPTOMES du module partagé (booléens), plus « autre » en texte libre. */
  declarerSymptomes: (id: string, appareil: string, s: Record<string, boolean | string | null>) =>
    appel<void>(`/api/fiches/sessions/${encodeURIComponent(id)}/symptomes`, {
      method: "POST", headers: { "X-Appareil": appareil }, body: JSON.stringify({ consentement: true, ...s }),
    }),

  /** Récit libre → brouillon de fiche + questions de relance. N'enregistre rien. */
  /** 20 s au plus : au-delà, la saisie se rabat sur la fiche préparée dans le téléphone. */
  remplirFiche: (text: string, opts: { aujourdhui?: string; fichePrecedente?: Brouillon["fiche"] } = {}) =>
    appel<Brouillon>("/api/ia/surf/session", { method: "POST", body: JSON.stringify({ text, ...opts }), signal: AbortSignal.timeout(20_000) }),

  /** Info ou intox : score, critères, incertitude. N'enregistre rien. */
  fiabilite: (text: string, signal?: AbortSignal) =>
    appel<Fiabilite>("/api/ia/fiabilite", { method: "POST", body: JSON.stringify({ text }), signal }),

  /** Assistant : réponse + modifications proposées (avant/après), jamais appliquées par le serveur. */
  chat: (corps: { document: string; demande: string; historique?: Array<{ role: "utilisateur" | "assistant"; texte: string }> }, signal?: AbortSignal) =>
    appel<ReponseChat>("/api/ia/chat", { method: "POST", body: JSON.stringify(corps), signal }),

  /** Assistant du site (bulle) : choisit et appelle les outils du site, renvoie réponse et cartes. N'enregistre rien. */
  agent: (corps: { messages: MessageAgent[]; langue: "fr" | "en"; page: string; aujourdhui: string }, signal?: AbortSignal) =>
    appel<ReponseAgent>("/api/ia/agent", { method: "POST", body: JSON.stringify(corps), signal: signal ?? AbortSignal.timeout(90_000) }),

  /** Supprime une fiche (symptômes compris) : propriétaire seulement (cookie du compte, ou X-Appareil du créateur). */
  supprimerSession: (id: string, appareil?: string) =>
    appel<void>(`/api/fiches/sessions/${encodeURIComponent(id)}`, { method: "DELETE", headers: appareil ? { "X-Appareil": appareil } : {} }),

  /** Passe une fiche non vérifiée (curl, MCP) en vérifiée. Admin seulement. */
  verifierFiche: (id: string) =>
    appel<Session | void>(`/api/fiches/sessions/${encodeURIComponent(id)}/verifier`, { method: "POST" }),

  /** Export CSV (symptômes compris). Admin seulement : renvoie le texte du fichier. */
  exportCsv: async (inclureNonVerifiees = false) => {
    let r: Response;
    try {
      r = await fetch(`${BASE}/api/fiches/export.csv${inclureNonVerifiees ? "?inclure=non_verifiees" : ""}`);
    } catch {
      throw new ErreurApi("Pas de connexion au serveur.", 0);
    }
    if (!r.ok) {
      const corps = await r.json().catch(() => ({}));
      throw new ErreurApi(messageErreur(r.status, corps.error), r.status);
    }
    return r.text();
  },
};
