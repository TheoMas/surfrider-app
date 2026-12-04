// Client du flux DocAgent pour le NAVIGATEUR : POST /api/ia/analyze (JSON { text, agents? }) ou
// POST /api/ia/verifier (multipart, champ « fichier »), réponse en Server-Sent Events (« data: {...}\n\n »).
// Même origine : le cookie de session part tout seul. Aucun texte d'interface ici : la page traduit
// les refus à partir du statut (401, 403, 429, 503…), du code et du délai Retry-After.
import type { EvenementFlux, RoleAgent } from "./types";

const BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";

/** Formats acceptés et taille maximale (mêmes règles que api/src/documents/documents.js). */
export const FORMATS = /\.(txt|md|pdf|docx)$/i;
export const ACCEPT = ".txt,.md,.pdf,.docx,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const TAILLE_MAX = 10 * 1024 * 1024;

/** Refus de l'API avant le flux. status 0 = pas de réponse (réseau). */
export class RefusAnalyse extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    public reessayerDansS?: number,
  ) {
    super(message);
    this.name = "RefusAnalyse";
  }
}

export type Source = { texte: string; agents?: string[] } | { fichier: File };

/**
 * Lance une analyse et appelle surEvenement pour chaque événement du flux, jusqu'à la fin.
 * Lève RefusAnalyse si l'API refuse (401 session expirée, 403, 429, 503, 413…) ou si le réseau tombe.
 * Une annulation (signal) lève l'AbortError du navigateur.
 */
export async function lancerAnalyse(source: Source, surEvenement: (e: EvenementFlux) => void, signal?: AbortSignal) {
  const init: RequestInit =
    "fichier" in source
      ? { method: "POST", body: formulaire(source.fichier), signal }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
          body: JSON.stringify({ text: source.texte, ...(source.agents && { agents: source.agents }) }),
          signal,
        };
  const chemin = "fichier" in source ? "/api/ia/verifier" : "/api/ia/analyze";

  let r: Response;
  try {
    r = await fetch(`${BASE}${chemin}`, init);
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new RefusAnalyse("", 0);
  }
  if (!r.ok || !r.body) {
    const corps = (await r.json().catch(() => ({}))) as { error?: string; code?: string };
    const apres = Number(r.headers.get("retry-after")) || undefined;
    throw new RefusAnalyse(corps.error ?? "", r.status, corps.code, apres);
  }
  await lireFlux(r.body, surEvenement);
}

function formulaire(f: File) {
  const fd = new FormData();
  fd.append("fichier", f, f.name);
  return fd;
}

/** Découpe un flux SSE en événements JSON (lignes « data: », blocs séparés par une ligne vide). */
export async function lireFlux(corps: ReadableStream<Uint8Array>, surEvenement: (e: EvenementFlux) => void) {
  const lecteur = corps.getReader();
  const decodeur = new TextDecoder();
  let tampon = "";
  const bloc = (b: string) => {
    const data = b
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).replace(/^ /, ""))
      .join("\n");
    if (!data) return;
    try {
      surEvenement(JSON.parse(data) as EvenementFlux);
    } catch {
      /* bloc illisible (coupure réseau au milieu) : ignoré */
    }
  };
  for (;;) {
    const { value, done } = await lecteur.read();
    if (done) break;
    tampon += decodeur.decode(value, { stream: true });
    let i;
    while ((i = tampon.search(/\r?\n\r?\n/)) >= 0) {
      bloc(tampon.slice(0, i));
      tampon = tampon.slice(i).replace(/^\r?\n\r?\n/, "");
    }
  }
  tampon += decodeur.decode();
  if (tampon.trim()) bloc(tampon);
}

/** Les agents et leur rôle (aucun nom de machine). Liste vide si l'API ne répond pas. */
export async function lireRoles(signal?: AbortSignal): Promise<RoleAgent[]> {
  try {
    const r = await fetch(`${BASE}/api/ia/status`, { signal });
    if (!r.ok) return [];
    const s = (await r.json()) as { roles?: RoleAgent[] };
    return Array.isArray(s.roles) ? s.roles : [];
  } catch {
    return [];
  }
}

/** Adresse d'export d'un rapport (.md ou .json), gardé en mémoire par l'API. */
export const urlExport = (id: string, format: "md" | "json") =>
  `${BASE}/api/ia/reports/${encodeURIComponent(id)}/export?format=${format}`;
