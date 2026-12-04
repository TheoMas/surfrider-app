// Couche LLM de l'API (DocAgent, remplissage des fiches, rapport) : plusieurs machines de l'équipe, Ollama ou llama.cpp, et tout ce qu'il faut
// pour que le service survive aux pannes.
//
//   OLLAMA_URL="principal=http://hote-a:11434=qwen3:14b,relecteur=llamacpp+http://hote-b:30000=gpt-oss-20b,secours=http://localhost:11434=gemma3:12b"
//
// Chaque entrée : [nom=]url[=modèle]. 1er = principal, 2e = relecteur, suivants = secours.
// Préfixe « llamacpp+ » pour un serveur llama.cpp (llama-server, API compatible OpenAI) au lieu d'Ollama.
//
// Robustesse :
//   - streaming : on détecte une machine figée (aucun token après DOCAGENT_FIRST_TOKEN_MS) ou un flux
//     coupé en route (rien reçu depuis DOCAGENT_IDLE_MS) sans attendre le délai total ;
//   - bascule : en cas d'échec, la machine suivante prend le relais ; une machine en panne est mise de côté ;
//   - sonde de santé : toutes les DOCAGENT_HEALTH_MS, chaque machine est interrogée ; une machine revenue
//     est réintégrée aussitôt, une machine disparue est écartée avant même qu'une analyse ne la sollicite ;
//   - file d'attente par machine (DOCAGENT_PARALLEL, 2 par défaut) : on n'envoie pas plus de requêtes
//     qu'une machine n'en traite, et si sa file est pleine trop longtemps on passe à la suivante ;
//   - annulation : si le client se déconnecte, les appels en cours sont interrompus (GPU libéré) ;
//   - réponse mal formée : on essaie un autre modèle, puis on réessaie une fois.
// Si tout échoue, AIUnavailable est levée et l'orchestrateur bascule sur les heuristiques sans modèle.
//
// Confidentialité : chaque machine est classée « machine » (localhost), « réseau privé » (LAN, Tailscale)
// ou « internet ». Le rapport indique où les données sont allées.
import { AsyncLocalStorage } from "node:async_hooks";
import { z } from "zod";
import { isPublic, nomModele } from "./guard.js";

const env = process.env;
const DEFAULT_MODEL = env.DOCAGENT_MODEL || "qwen3:14b";
const KEEP_ALIVE = env.DOCAGENT_KEEP_ALIVE || "6h";
export const TIMEOUTS = {
  total: Number(env.DOCAGENT_TIMEOUT_MS) || 180_000, // durée max d'un appel
  firstToken: Number(env.DOCAGENT_FIRST_TOKEN_MS) || 45_000, // modèle à charger + lecture du prompt
  idle: Number(env.DOCAGENT_IDLE_MS) || 15_000, // silence max entre deux morceaux du flux
  queue: Number(env.DOCAGENT_QUEUE_MS) || 60_000, // attente max dans la file d'une machine
  health: Number(env.DOCAGENT_HEALTH_MS) || 15_000, // période de la sonde de santé
  probe: Number(env.DOCAGENT_PROBE_MS) || 4_000, // délai max d'une sonde
};
const RETRY_AFTER_MS = { unreachable: 20_000, missing_model: 300_000, error: 10_000 };

function zone(host) {
  if (/^(localhost|127\.|\[?::1\]?$)/.test(host)) return "machine";
  if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(host) || /\.(local|lan|ts\.net)$/.test(host)) return "réseau privé";
  return "internet";
}

const PARALLEL = Object.fromEntries(
  (env.DOCAGENT_PARALLEL || "").split(",").filter(Boolean).map((p) => p.split("=").map((s) => s.trim())).map(([k, v]) => [k, Number(v)])
);

export const ENDPOINTS = (env.OLLAMA_URL || "http://localhost:11434")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)
  .map((spec, i) => {
    const parts = spec.split("=");
    const name = /^(https?:|llamacpp\+)/.test(parts[0]) ? (i === 0 ? "principal" : `serveur${i + 1}`) : parts.shift();
    const kind = parts[0].startsWith("llamacpp+") ? "llamacpp" : "ollama";
    const url = parts[0].replace(/^llamacpp\+/, "").replace(/\/$/, "");
    const host = new URL(url).hostname;
    return {
      name, kind, url, host, model: parts[1] || DEFAULT_MODEL, zone: zone(host),
      downUntil: 0, downKind: null, lastError: null, latencyMs: null, lastCheck: null,
      max: PARALLEL[name] || PARALLEL["*"] || 2, active: 0, waiters: [], events: [],
    };
  });

// Machine préférée par agent : 0 = principal, 1 = relecteur. Modifiable : SURF_ROUTES="correcteur=secours"
const ROUTES = { analyste: 0, structureur: 0, coherence: 0, fiabilite: 0, correcteur: 0, synthese: 0, verification: 1 };
for (const pair of (env.SURF_ROUTES || "").split(",").filter(Boolean)) {
  const [agent, target] = pair.split("=").map((s) => s.trim());
  const idx = ENDPOINTS.findIndex((e) => e.name === target);
  if (idx >= 0) ROUTES[agent] = idx;
}

export class AIUnavailable extends Error {}
/** L'analyse a été annulée (client parti) : on n'essaie pas d'autre machine. */
export class Cancelled extends AIUnavailable {}

const offline = () => env.SURF_OFFLINE === "1";
const up = (e) => Date.now() >= e.downUntil;
/** Nom public d'une machine : son rôle (principal, relecteur, secours), jamais son nom ni son adresse. */
export function alias(ep) {
  const i = ENDPOINTS.indexOf(ep);
  return i === 0 ? "modèle principal" : i === 1 ? "modèle relecteur" : `modèle de secours ${i - 1}`;
}
/** En public (site, curl, MCP), une machine n'est désignée que par son rôle ; en local, par son nom. */
export const nomPublic = (ep) => (isPublic() ? alias(ep) : ep.name);
/** « modèle principal · qwen3:14b » : en public, jamais de chemin de fichier de modèle. */
export const label = (ep) => `${nomPublic(ep)} · ${isPublic() ? nomModele(ep.model) : ep.model}`;

const echapper = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Remplace les noms et noms d'hôte des machines par leur rôle dans un texte public (messages d'erreur…). */
export function masquerMachines(texte) {
  if (typeof texte !== "string") return texte;
  const paires = ENDPOINTS.flatMap((e) => [[e.name, alias(e)], [e.host, alias(e)]])
    .filter(([k]) => k && !/^[\d.:[\]]+$/.test(k)) // les IP sont masquées ailleurs
    .sort((a, b) => b[0].length - a[0].length);
  return paires.reduce((t, [k, v]) => t.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${echapper(k)}(?![\\p{L}\\p{N}_])`, "giu"), v), texte);
}

function logEvent(ep, msg) {
  ep.events.push({ at: new Date().toISOString(), msg });
  if (ep.events.length > 20) ep.events.shift();
  if (env.SURF_QUIET !== "1") console.error(`[llm] ${ep.name} : ${msg}`);
}

function markDown(ep, { message, retryAfter, kind = "error" }) {
  const wasUp = up(ep);
  ep.downUntil = Date.now() + retryAfter;
  ep.downKind = kind;
  ep.lastError = message;
  if (wasUp) logEvent(ep, `écartée ${Math.round(retryAfter / 1000)} s (${message})`);
}

function markUp(ep, why) {
  if (up(ep) && !ep.lastError) return;
  ep.downUntil = 0;
  ep.downKind = null;
  ep.lastError = null;
  logEvent(ep, `de retour (${why})`);
}

// Contexte d'un agent : son id (routage), ses mesures et le signal d'annulation de l'analyse.
const store = new AsyncLocalStorage();
export const withMetrics = (agentId, fn, signal) => {
  const metrics = { prompt_tokens: 0, output_tokens: 0, generation_ms: 0, calls: 0, served_by: new Set(), hosts: new Set() };
  return store.run({ agentId, metrics, signal }, fn).then((result) => ({
    result,
    metrics: { ...metrics, served_by: [...metrics.served_by], hosts: [...metrics.hosts] },
  }));
};

export function aiStatus() {
  const endpoints = ENDPOINTS.map((e) => ({
    name: e.name, kind: e.kind, url: e.url, model: e.model, zone: e.zone, up: up(e), lastError: e.lastError,
    latencyMs: e.latencyMs, lastCheck: e.lastCheck, active: e.active, queued: e.waiters.length, max: e.max, events: e.events.slice(-5),
  }));
  const available = !offline() && endpoints.some((e) => e.up);
  const alive = ENDPOINTS.filter(up);
  return {
    available,
    reason: offline() ? "mode sans modèle forcé (SURF_OFFLINE=1)" : available ? null : ENDPOINTS.map((e) => `${nomPublic(e)} : ${e.lastError}`).join(" ; "),
    endpoints,
    routes: Object.fromEntries(Object.entries(ROUTES).map(([a, i]) => [a, ENDPOINTS[i]?.name ?? ENDPOINTS[0].name])),
    crossCheck: alive.length >= 2 && new Set(alive.map((e) => e.model)).size >= 2,
  };
}

/** Réactive toutes les machines (ex. après avoir lancé Ollama ou téléchargé un modèle). */
export function resetAI() {
  for (const e of ENDPOINTS) { e.downUntil = 0; e.downKind = null; e.lastError = null; }
}

// ───────────────────────── Sonde de santé ─────────────────────────

/** Interroge une machine : joignable ? modèle présent ? Met à jour son état. */
export async function probe(ep) {
  const t0 = Date.now();
  try {
    const r = await fetch(ep.kind === "llamacpp" ? `${ep.url}/health` : `${ep.url}/api/tags`, { signal: AbortSignal.timeout(TIMEOUTS.probe) });
    ep.latencyMs = Date.now() - t0;
    ep.lastCheck = new Date().toISOString();
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    if (ep.kind === "ollama") {
      const names = (await r.json()).models.map((m) => m.name);
      if (!names.includes(ep.model) && !names.includes(`${ep.model}:latest`)) {
        markDown(ep, { message: `modèle « ${ep.model} » absent (ollama pull ${ep.model})`, retryAfter: RETRY_AFTER_MS.missing_model, kind: "missing_model" });
        return false;
      }
    }
    // Machine joignable avec son modèle : on la réintègre si elle avait été écartée pour panne réseau ou modèle absent.
    if (!up(ep) && ["unreachable", "health", "missing_model"].includes(ep.downKind)) markUp(ep, `sonde OK en ${ep.latencyMs} ms`);
    return true;
  } catch (e) {
    ep.lastCheck = new Date().toISOString();
    markDown(ep, { message: `sonde de santé sans réponse (${e.name === "TimeoutError" ? "délai dépassé" : e.message})`, retryAfter: TIMEOUTS.health * 2, kind: "health" });
    return false;
  }
}

export const probeAll = () => Promise.all(ENDPOINTS.map(probe));

let monitor = null;
/** Lance la sonde de santé périodique (serveur HTTP et MCP). */
export function startHealthMonitor() {
  if (monitor || offline()) return;
  probeAll();
  monitor = setInterval(probeAll, TIMEOUTS.health);
  monitor.unref();
}
export function stopHealthMonitor() {
  clearInterval(monitor);
  monitor = null;
}

/** Charge les modèles en mémoire dès le démarrage, pour éviter ~1 min d'attente à la 1re analyse. */
export function warmUp() {
  if (offline()) return Promise.resolve([]);
  return Promise.all(
    ENDPOINTS.map(async (e) => {
      const t0 = Date.now();
      if (e.kind === "llamacpp") return `${label(e)} ${(await probe(e)) ? "prêt (llama.cpp)" : "injoignable"}`;
      try {
        const r = await fetch(`${e.url}/api/generate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: e.model, keep_alive: KEEP_ALIVE }), // sans prompt : charge le modèle seulement
          signal: AbortSignal.timeout(TIMEOUTS.total),
        });
        return `${label(e)} ${r.ok ? `chargé en ${((Date.now() - t0) / 1000).toFixed(1)} s` : `non chargé (HTTP ${r.status})`}`;
      } catch {
        return `${label(e)} injoignable`;
      }
    })
  );
}

/** Modèles installés sur chaque machine (null si injoignable). */
export async function installedModels() {
  return Promise.all(
    ENDPOINTS.map(async (e) => {
      try {
        if (e.kind === "llamacpp") {
          const r = await fetch(`${e.url}/v1/models`, { signal: AbortSignal.timeout(TIMEOUTS.probe) });
          return { name: e.name, url: e.url, wanted: e.model, models: [e.model, ...(await r.json()).data.map((m) => m.id)] };
        }
        const r = await fetch(`${e.url}/api/tags`, { signal: AbortSignal.timeout(TIMEOUTS.probe) });
        return { name: e.name, url: e.url, wanted: e.model, models: (await r.json()).models.map((m) => m.name) };
      } catch {
        return { name: e.name, url: e.url, wanted: e.model, models: null };
      }
    })
  );
}

// ───────────────────────── File d'attente par machine ─────────────────────────

function acquire(ep, signal) {
  if (ep.active < ep.max) {
    ep.active++;
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const waiter = {
      grant: () => { cleanup(); ep.active++; resolve(); },
    };
    const remove = () => { ep.waiters = ep.waiters.filter((w) => w !== waiter); };
    const timer = setTimeout(() => { remove(); cleanup(); reject(fail(`file d'attente pleine depuis ${TIMEOUTS.queue / 1000} s`)); }, TIMEOUTS.queue);
    const onAbort = () => { remove(); cleanup(); reject(new Cancelled("analyse annulée")); };
    const cleanup = () => { clearTimeout(timer); signal?.removeEventListener("abort", onAbort); };
    signal?.addEventListener("abort", onAbort, { once: true });
    ep.waiters.push(waiter);
  });
}

function release(ep) {
  ep.active--;
  ep.waiters.shift()?.grant();
}

// ───────────────────────── Appel avec bascule ─────────────────────────

/**
 * Appelle la machine préférée de la route (puis les autres) et renvoie { data, by }.
 * @param {{system: string, prompt: string, schema: z.ZodType, route?: string, avoid?: string}} opts
 *   route : id de route (par défaut l'agent en cours) ; avoid : `by` d'un appel précédent dont il faut un modèle différent
 */
export async function ask({ system, prompt, schema, route, avoid }) {
  if (offline()) throw new AIUnavailable("mode sans modèle forcé (SURF_OFFLINE=1)");
  const signal = store.getStore()?.signal;
  if (signal?.aborted) throw new Cancelled("analyse annulée");
  const preferred = ENDPOINTS[ROUTES[route ?? store.getStore()?.agentId] ?? 0] ?? ENDPOINTS[0];
  const avoidModel = avoid?.split(" · ")[1];
  const order = [preferred, ...ENDPOINTS.filter((e) => e !== preferred)].filter(up).filter((e) => !avoidModel || e.model !== avoidModel);
  if (!order.length) throw new AIUnavailable(avoid ? "pas de second modèle disponible" : aiStatus().reason || "aucune machine disponible");

  const req = { system, prompt, schema };
  const attempt = async (ep) => {
    await acquire(ep, signal);
    try {
      const call = ep.kind === "llamacpp" ? callLlamaCpp : callOllama;
      return { data: await call(ep, req, signal), by: label(ep) };
    } finally {
      release(ep);
    }
  };

  const errors = [];
  let onlyBadOutput = true;
  for (const ep of order) {
    try {
      return await attempt(ep);
    } catch (e) {
      if (e instanceof Cancelled) throw e;
      errors.push(`${nomPublic(ep)} : ${e.message}`);
      if (e.retryAfter) markDown(ep, e);
      if (!e.badOutput) onlyBadOutput = false;
    }
  }
  // Toutes les réponses étaient mal formées (machines saines) : une seconde chance sur la machine préférée.
  if (onlyBadOutput && up(order[0])) {
    try {
      return await attempt(order[0]);
    } catch (e) {
      if (e instanceof Cancelled) throw e;
      errors.push(`${nomPublic(order[0])} (2e essai) : ${e.message}`);
    }
  }
  throw new AIUnavailable(errors.join(" ; "));
}

/** Raccourci : renvoie seulement l'objet validé. */
export const askStructured = async (opts) => (await ask(opts)).data;

function fail(message, { retryAfter = 0, kind = "error", badOutput = false } = {}) {
  return Object.assign(new Error(message), { retryAfter, kind, badOutput });
}

/**
 * Requête en streaming, lue ligne par ligne, avec trois délais :
 * premier morceau (machine figée), inactivité (flux coupé), total.
 * Renvoie { status, text? } ; appelle onLine(ligne) pour chaque ligne reçue si status = 200.
 */
async function streamRequest(url, body, onLine, signal) {
  const ctrl = new AbortController();
  let reason = null;
  const kill = (r) => { reason ??= r; ctrl.abort(); };
  const onOuter = () => kill({ cancelled: true });
  signal?.addEventListener("abort", onOuter, { once: true });
  const total = setTimeout(() => kill({ message: `trop lent (> ${TIMEOUTS.total / 1000} s)`, retryAfter: RETRY_AFTER_MS.error }), TIMEOUTS.total);
  let idle = setTimeout(() => kill({ message: `aucune réponse après ${TIMEOUTS.firstToken / 1000} s`, retryAfter: RETRY_AFTER_MS.unreachable, kind: "unreachable" }), TIMEOUTS.firstToken);
  const bump = () => {
    clearTimeout(idle);
    idle = setTimeout(() => kill({ message: `flux interrompu (rien reçu depuis ${TIMEOUTS.idle / 1000} s)`, retryAfter: RETRY_AFTER_MS.error }), TIMEOUTS.idle);
  };
  const explain = (e, phase) => {
    if (reason?.cancelled || signal?.aborted) return new Cancelled("analyse annulée");
    if (reason) return fail(reason.message, reason);
    if (e?.badOutput) return e;
    return phase === "connect"
      ? fail("injoignable (serveur lancé ? réseau ?)", { retryAfter: RETRY_AFTER_MS.unreachable, kind: "unreachable" })
      : fail("connexion coupée pendant la réponse", { retryAfter: RETRY_AFTER_MS.error });
  };
  try {
    let res;
    try {
      res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctrl.signal });
    } catch (e) {
      throw explain(e, "connect");
    }
    if (!res.ok) {
      let text = "";
      try { text = await res.text(); } catch { /* corps illisible */ }
      return { status: res.status, text };
    }
    try {
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        bump();
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (line) onLine(line);
        }
      }
      if (buf.trim()) onLine(buf.trim());
    } catch (e) {
      throw explain(e, "stream");
    }
    return { status: 200 };
  } finally {
    clearTimeout(total);
    clearTimeout(idle);
    signal?.removeEventListener("abort", onOuter);
  }
}

const systemWithSchema = (system, jsonSchema) => `${system}\nRéponds uniquement en JSON conforme à ce schéma :\n${JSON.stringify(jsonSchema)}`;

async function callOllama(ep, { system, prompt, schema }, signal) {
  const jsonSchema = z.toJSONSchema(schema);
  let content = "";
  let final = null;
  let streamError = null;
  const r = await streamRequest(
    `${ep.url}/api/chat`,
    {
      model: ep.model,
      stream: true,
      ...(!ep.noThink && { think: false }), // pas de raisonnement caché : plus rapide, sortie directe en JSON
      format: jsonSchema, // sortie contrainte : seul un JSON conforme au schéma peut être produit
      options: { temperature: 0.2, num_ctx: 16384 },
      keep_alive: KEEP_ALIVE,
      messages: [
        { role: "system", content: systemWithSchema(system, jsonSchema) },
        { role: "user", content: prompt },
      ],
    },
    (line) => {
      let j;
      try { j = JSON.parse(line); } catch { return; }
      if (j.error) streamError = j.error;
      content += j.message?.content ?? "";
      if (j.done) final = j;
    },
    signal
  );
  if (r.status !== 200) {
    if (r.status === 404) throw fail(`modèle « ${ep.model} » absent (ollama pull ${ep.model})`, { retryAfter: RETRY_AFTER_MS.missing_model, kind: "missing_model" });
    if (/think/i.test(r.text) && !ep.noThink) {
      ep.noThink = true; // modèle sans mode « raisonnement » : on réessaie sans l'option
      return callOllama(ep, { system, prompt, schema }, signal);
    }
    throw fail(`erreur ${r.status} : ${r.text.slice(0, 160)}`, { retryAfter: RETRY_AFTER_MS.error });
  }
  if (streamError) throw fail(`erreur Ollama : ${String(streamError).slice(0, 160)}`, { retryAfter: RETRY_AFTER_MS.error });
  if (!final) throw fail("flux incomplet", { retryAfter: RETRY_AFTER_MS.error });
  record(ep, { prompt: final.prompt_eval_count, output: final.eval_count, ms: (final.eval_duration ?? 0) / 1e6 });
  return finish(content, final.done_reason === "length", schema);
}

// llama.cpp (llama-server) : API compatible OpenAI en SSE, sortie contrainte par `response_format.json_schema`.
async function callLlamaCpp(ep, { system, prompt, schema }, signal) {
  const jsonSchema = z.toJSONSchema(schema);
  let content = "";
  let finishReason = null;
  let usage = null;
  let timings = null;
  let ended = false;
  const r = await streamRequest(
    `${ep.url}/v1/chat/completions`,
    {
      model: ep.model,
      stream: true,
      stream_options: { include_usage: true },
      temperature: 0.2,
      response_format: { type: "json_schema", json_schema: { name: "reponse", schema: jsonSchema } },
      // Modèles « à raisonnement » : Qwen3 répond directement, gpt-oss raisonne peu (les autres ignorent ces options).
      chat_template_kwargs: { enable_thinking: false, reasoning_effort: env.DOCAGENT_REASONING || "low" },
      messages: [
        { role: "system", content: systemWithSchema(system, jsonSchema) },
        { role: "user", content: prompt },
      ],
    },
    (line) => {
      if (!line.startsWith("data:")) return;
      const payload = line.slice(5).trim();
      if (payload === "[DONE]") { ended = true; return; }
      let j;
      try { j = JSON.parse(payload); } catch { return; }
      const c = j.choices?.[0];
      content += c?.delta?.content ?? "";
      finishReason = c?.finish_reason ?? finishReason;
      usage = j.usage ?? usage;
      timings = j.timings ?? timings;
    },
    signal
  );
  if (r.status !== 200) throw fail(`erreur ${r.status} : ${r.text.slice(0, 160)}`, { retryAfter: RETRY_AFTER_MS.error });
  if (!ended && !finishReason) throw fail("flux incomplet", { retryAfter: RETRY_AFTER_MS.error });
  record(ep, { prompt: usage?.prompt_tokens ?? timings?.prompt_n, output: usage?.completion_tokens ?? timings?.predicted_n, ms: timings?.predicted_ms });
  return finish(content, finishReason === "length", schema);
}

function record(ep, { prompt = 0, output = 0, ms = 0 }) {
  const m = store.getStore()?.metrics;
  if (!m) return;
  m.calls += 1;
  m.prompt_tokens += prompt ?? 0;
  m.output_tokens += output ?? 0;
  m.generation_ms += Math.round(ms ?? 0);
  m.served_by.add(label(ep));
  m.hosts.add(ep.host);
}

function finish(content, truncated, schema) {
  if (truncated) throw fail("réponse tronquée", { badOutput: true });
  let parsed;
  try {
    parsed = JSON.parse(content ?? "");
  } catch {
    throw fail("JSON invalide", { badOutput: true });
  }
  const check = schema.safeParse(parsed);
  if (!check.success) throw fail("réponse non conforme au schéma", { badOutput: true });
  return check.data;
}

/** Résume où sont allées les données, à partir des machines réellement utilisées. */
export function privacySummary(hosts) {
  const used = ENDPOINTS.filter((e) => hosts.includes(e.host));
  if (!used.length || used.every((e) => e.zone === "machine")) return { niveau: "machine", texte: "aucune" };
  const internet = used.filter((e) => e.zone === "internet");
  if (internet.length) return { niveau: "internet", texte: isPublic() ? "vers un serveur hors réseau privé" : `vers ${[...new Set(internet.map((e) => e.host))].join(", ")} (hors réseau privé)` };
  const remote = used.filter((e) => e.zone !== "machine");
  return { niveau: "réseau privé", texte: `uniquement vers ${[...new Set(remote.map(nomPublic))].join(", ")} (réseau privé de l'équipe)` };
}
