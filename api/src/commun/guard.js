// Protection du site public : chaque requête coûteuse fait travailler les GPU de l'équipe,
// donc on limite par IP (débit + requêtes simultanées), on plafonne le total d'analyses en cours,
// on réserve les routes d'équipe et d'administration par rôle (comptes : identifier, exigerRole)
// et on masque les adresses internes des machines.
import { timingSafeEqual } from "node:crypto";
import { masquerMachines } from "./llm.js"; // import circulaire sans risque : utilisé seulement à l'appel

const env = process.env;
/**
 * Mode public : rôles exigés (exigerRole), adresses internes masquées.
 * Forcé dès que NODE_ENV=production (réglé par le Containerfile) : un oubli dans le .env ne peut rien ouvrir.
 */
export const isPublic = () => env.SURF_PUBLIC === "1" || env.NODE_ENV === "production";

/**
 * Comparaison de jetons, unique pour l'admin, le MCP et le jeton interne de Next.
 * Un jeton attendu vide ne valide JAMAIS rien (secret manquant, en-tête effacé par NPM…).
 */
export function jetonValide(attendu, recu) {
  if (!attendu || !recu) return false;
  const a = Buffer.from(String(attendu)), b = Buffer.from(String(recu));
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Le client est-il un terminal ? (User-Agent curl ou wget) */
export const estTerminal = (req) => /^(curl|wget)\//i.test(req.get("user-agent") || "");

/** Requête de lecture signée par le rendu serveur de Next (en-tête X-Surf-Interne). Jamais une écriture. */
export const appelInterne = (req) => req.method === "GET" && jetonValide(env.SURF_INTERNAL_TOKEN, req.get("x-surf-interne"));

/** SURF_TRUST_PROXY converti pour Express : « 1 » est un nombre de sauts, pas une adresse. */
export function trustProxy(raw = env.SURF_TRUST_PROXY ?? "loopback") {
  if (/^\d+$/.test(raw)) return Number(raw);
  if (raw === "true") return true;
  if (raw === "false") return false;
  return raw;
}

/**
 * CORS : en production, tout passe par la même origine (NPM) → aucun en-tête CORS.
 * En développement, Next tourne sur localhost:3000 et l'API à côté : on n'ouvre qu'à lui.
 */
export function corsOrigin(origin) {
  if (isPublic() || !origin) return null;
  const ok = (env.SURF_CORS_ORIGINS || "http://localhost:3000").split(",").map((o) => o.trim());
  return ok.includes(origin) ? origin : null;
}

/**
 * En-têtes communs à toutes les réponses (montés en premier par server.js) : CORS de développement
 * (avec le cookie de session : Allow-Credentials), Vary, nosniff, aucun cache ; réponse directe aux OPTIONS.
 */
export function entetesCommunes(req, res, next) {
  // CORS : rien en production (même origine via NPM), localhost:3000 seulement en développement.
  const origin = corsOrigin(req.get("origin"));
  if (origin) res.set({
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Appareil, Authorization, X-Surf-Admin",
    "Access-Control-Expose-Headers": "X-Rapport-Id, Retry-After",
  });
  // Sur toutes les réponses, web comme curl : la même adresse sert du texte ou du HTML selon le User-Agent,
  // aucun cache (navigateur, NPM) ne doit servir l'un à la place de l'autre.
  res.vary("User-Agent");
  if (origin) res.vary("Origin");
  res.set({ "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" });
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
}

/** Signal annulé si le client part avant la fin : les appels aux modèles s'arrêtent (GPU libéré). */
export function annulable(res) {
  const ctrl = new AbortController();
  res.on("close", () => { if (!res.writableFinished) ctrl.abort(); });
  return ctrl.signal;
}

/** « 10/15m » → { max: 10, windowMs: 900000 }. Unités : s, m, h. */
export function parseRate(spec, fallback) {
  const m = /^\s*(\d+)\s*\/\s*(\d+)?\s*(s|m|h)\s*$/.exec(spec ?? "");
  if (!m) return parseRate(fallback);
  const unit = { s: 1000, m: 60_000, h: 3_600_000 }[m[3]];
  return { max: Number(m[1]), windowMs: Number(m[2] ?? 1) * unit };
}

/** Fenêtre fixe par clé (IP). */
export function createRateLimiter({ max, windowMs }) {
  const hits = new Map(); // clé → { count, resetAt }
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
  }, Math.min(windowMs, 60_000));
  sweep.unref();
  return {
    hit(key) {
      const now = Date.now();
      let h = hits.get(key);
      if (!h || h.resetAt <= now) hits.set(key, (h = { count: 0, resetAt: now + windowMs }));
      h.count++;
      return { ok: h.count <= max, retryAfterS: Math.ceil((h.resetAt - now) / 1000), remaining: Math.max(0, max - h.count) };
    },
  };
}

/** Requêtes simultanées : par IP et au total. */
export function createConcurrency({ perIp, global }) {
  const byIp = new Map();
  let total = 0;
  return {
    get total() { return total; },
    acquire(key) {
      const n = byIp.get(key) ?? 0;
      if (n >= perIp) return { error: "ip" };
      if (total >= global) return { error: "global" };
      byIp.set(key, n + 1);
      total++;
      let released = false;
      return {
        release() {
          if (released) return;
          released = true;
          total--;
          const left = (byIp.get(key) ?? 1) - 1;
          left > 0 ? byIp.set(key, left) : byIp.delete(key);
        },
      };
    },
  };
}

/**
 * Middleware express : débit par IP, puis requêtes simultanées (par IP et au total).
 * La place est rendue quand la réponse se termine ou que le client part.
 * slots : places partagées avec un autre guard (mêmes GPU, compteurs de débit séparés).
 */
export function guard({ name, rate, perIp, global, retryAfterBusyS = 20, slots: partagees }) {
  const limiter = createRateLimiter(rate);
  const slots = partagees ?? createConcurrency({ perIp, global });
  const mw = (req, res, next) => {
    if (appelInterne(req)) return next(); // lectures du rendu serveur de Next : exemptées
    const key = req.ip || "inconnu";
    const r = limiter.hit(key);
    res.set("RateLimit-Policy", `${rate.max};w=${Math.round(rate.windowMs / 1000)}`);
    if (!r.ok) {
      res.set("Retry-After", String(r.retryAfterS));
      return refus(req, res, 429, `Trop de demandes (${name}) : réessayez dans ${humanDelay(r.retryAfterS)}.`);
    }
    const slot = slots.acquire(key);
    if (slot.error) {
      res.set("Retry-After", String(retryAfterBusyS));
      return slot.error === "ip"
        ? refus(req, res, 429, `Une demande (${name}) est déjà en cours : attendez qu'elle se termine, puis réessayez dans ${humanDelay(retryAfterBusyS)}.`)
        : refus(req, res, 503, `Les modèles sont occupés (${global} demandes en cours) : réessayez dans quelques secondes.`);
    }
    res.on("close", slot.release);
    res.on("finish", slot.release);
    next();
  };
  mw.slots = slots;
  /**
   * Même compteur, hors middleware : pour une écriture qui n'est pas une requête HTTP à elle seule
   * (outil MCP confirmer_session). Jamais d'exemption par le jeton interne : c'est une écriture.
   * Renvoie null si c'est permis, sinon le message de refus.
   */
  mw.verifier = (ip) => {
    const r = limiter.hit(ip || "inconnu");
    return r.ok ? null : `Trop de demandes (${name}) : réessayez dans ${humanDelay(r.retryAfterS)}.`;
  };
  /**
   * Débit PUIS place de concurrence, hors middleware : pour un outil MCP qui appelle les modèles.
   * Renvoie { erreur } ou { liberer } ; liberer() doit être appelé quand l'appel se termine (finally).
   */
  mw.reserver = (ip) => {
    const key = ip || "inconnu";
    const refusDebit = mw.verifier(key);
    if (refusDebit) return { erreur: refusDebit };
    const slot = slots.acquire(key);
    if (slot.error === "ip") return { erreur: `Une demande (${name}) est déjà en cours depuis votre appareil : attendez qu'elle se termine.` };
    if (slot.error) return { erreur: `Les modèles sont occupés (${global} demandes en cours) : réessayez dans quelques secondes.` };
    return { liberer: slot.release };
  };
  return mw;
}

/** Refus en JSON, ou en texte pour les écrans curl (req.ecranTexte, posé par terminal.js). */
const refus = (req, res, status, error) =>
  req.ecranTexte ? res.status(status).type("text/plain; charset=utf-8").send(`\n  ${error}\n\n`) : res.status(status).json({ error });

const humanDelay = (s) => (s < 90 ? `${s} s` : `${Math.ceil(s / 60)} min`);

/** Lit les limites depuis l'environnement (valeurs par défaut pensées pour une démo publique). */
export function limitsFromEnv() {
  const int = (v, d) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : d);
  return {
    analyze: {
      name: "analyse",
      rate: parseRate(env.DOCAGENT_RATE_ANALYZE, "10/15m"),
      perIp: int(env.DOCAGENT_MAX_PER_IP, 1),
      global: int(env.DOCAGENT_MAX_ANALYSES, 4),
    },
    surf: {
      name: "fiche de session",
      rate: parseRate(env.SURF_RATE_SURF, "30/15m"),
      perIp: int(env.SURF_MAX_PER_IP_SURF, 2),
      global: int(env.SURF_MAX_SURF, 8),
    },
    fiches: {
      name: "enregistrement de fiches",
      rate: parseRate(env.SURF_RATE_FICHES, "20/15m"),
      perIp: 3,
      global: 50,
    },
    agent: {
      name: "assistant du site",
      rate: parseRate(env.SURF_RATE_AGENT, "40/15m"),
      perIp: 1,
      global: int(env.SURF_MAX_AGENT, 6),
    },
    light: { name: "requêtes", rate: parseRate(env.SURF_RATE_LIGHT, "120/1m"), perIp: 20, global: 500 },
    // Comptes : connexion (et tout ce qui vérifie un mot de passe), inscription. Comptés à chaque essai.
    connexion: { name: "connexion", rate: parseRate(env.SURF_RATE_CONNEXION, "10/15m"), perIp: 3, global: 100 },
    inscription: { name: "inscription", rate: parseRate(env.SURF_RATE_INSCRIPTION, "5/1h"), perIp: 2, global: 50 },
  };
}

// ───────────── Comptes : qui fait la requête, et a-t-il le droit ? ─────────────

/** Origines du site web (SURF_WEB_URL ; plus http://localhost:3000 hors production). */
export function originesWeb() {
  const site = (env.SURF_WEB_URL || "https://surfrider-app.nirox-server.com").replace(/\/+$/, "");
  return isPublic() ? [site] : [site, "http://localhost:3000"];
}

const ecriture = (req) => !["GET", "HEAD", "OPTIONS"].includes(req.method);
/** Écriture envoyée par une page d'un autre site (Origin présente et différente du site) ? */
export const origineEtrangere = (req) => ecriture(req) && Boolean(req.get("origin")) && !originesWeb().includes(req.get("origin"));

/**
 * Anti-CSRF des écritures de comptes : refus si l'en-tête Origin est présent et n'est pas le site.
 * Sans Origin (curl, script, rendu serveur de Next), l'écriture passe : il faut de toute façon s'authentifier.
 */
export function origineDuSite(req, res, next) {
  if (origineEtrangere(req)) return res.status(403).json({ error: "Requête refusée : elle ne vient pas du site.", code: "origine_refusee" });
  next();
}

/**
 * Middleware « identifier » (monté par server.js sur toutes les routes, terminal compris) : pose req.compte
 * ({ id, pseudo, role, cree_le }) et req.authPar (« cookie » | « jeton » | « maitre »), ou rien si anonyme.
 * Essaie dans cet ordre, le premier valide l'emporte :
 *   1. cookie surf_session (navigateur) ; durée glissante prolongée au plus une fois par heure (nouveau cookie) ;
 *      ignoré pour une écriture venue d'un autre site (anti-CSRF) ;
 *   2. Authorization: Bearer <jeton personnel> (équipe, admin : curl) ;
 *   3. X-Surf-Admin: <jeton maître> (SURF_ADMIN_TOKEN, scripts) : compte admin synthétique (COMPTE_MAITRE).
 * comptes : le magasin de comptes/comptes.js (lireSession, parJetonPersonnel), poserCookie : idem.
 */
export function identifier(comptes, { poserCookie, lireCookie, compteMaitre }) {
  return (req, res, next) => {
    const cookie = lireCookie(req.get("cookie"));
    if (cookie && !origineEtrangere(req)) {
      const s = comptes.lireSession(cookie);
      if (s) {
        req.compte = s.compte;
        req.authPar = "cookie";
        req.sessionConnexion = s.jetonHash;
        if (s.prolongerMs) poserCookie(res, cookie, s.prolongerMs);
        return next();
      }
    }
    const bearer = /^Bearer\s+(\S+)\s*$/i.exec(req.get("authorization") || "")?.[1];
    if (bearer) {
      const c = comptes.parJetonPersonnel(bearer);
      if (c) { req.compte = c; req.authPar = "jeton"; return next(); }
    }
    if (jetonValide(env.SURF_ADMIN_TOKEN, req.get("x-surf-admin"))) {
      req.compte = compteMaitre;
      req.authPar = "maitre";
    }
    next();
  };
}

const RANG = { surfeur: 1, equipe: 2, admin: 3 };
/** Le compte de la requête a-t-il au moins ce rôle ? */
export const aLeRole = (req, role) => Boolean(req.compte) && (RANG[req.compte.role] ?? 0) >= RANG[role];

/**
 * Garde par rôle (« equipe » ou « admin »), après identifier. Refus :
 *   401 { error, code: "connexion_requise" } si anonyme ; 403 { error, code: "role_insuffisant" } sinon.
 * HORS MODE PUBLIC (ni SURF_PUBLIC=1 ni NODE_ENV=production), TOUT PASSE, comme avant les comptes : c'est le
 * réglage des tests et du développement local (npm start), jamais celui de la production (forcé par NODE_ENV).
 */
export function exigerRole(role) {
  return (req, res, next) => {
    if (!isPublic() || aLeRole(req, role)) return next();
    if (!req.compte) return refusAcces(req, res, 401, "connexion_requise", "Connectez-vous avec un compte de l'équipe pour continuer.");
    return refusAcces(req, res, 403, "role_insuffisant", role === "admin" ? "Réservé aux administrateurs." : "Réservé à l'équipe.");
  };
}

const refusAcces = (req, res, status, code, error) =>
  req.ecranTexte ? res.status(status).type("text/plain; charset=utf-8").send(`\n  ${error}\n\n`) : res.status(status).json({ error, code });

/** Ancien nom, gardé comme simple alias : routes d'administration (export CSV, vérifier une fiche, reset IA). */
export const requireAdmin = exigerRole("admin");

// ───────────── Masquage des adresses internes (IP Tailscale, URL des machines) ─────────────

const URL_RE = /\bhttps?:\/\/[^\s"'),;]+/gi;
const IP_RE = /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g;
// Chemin de fichier absolu (Unix ou Windows) : « /home/x/modeles/m.gguf », « C:\modeles\m.gguf ».
const CHEMIN_RE = /(?<![\w.:/])(?:\/[\w.@+-]+){2,}\/?|\b[A-Za-z]:\\[^\s"'),;]+/g;
/** Adresses (URL, IP), chemins de fichiers et noms des machines remplacés : en public, une machine n'est qu'un rôle. */
export const scrub = (s) => (typeof s === "string"
  ? masquerMachines(s.replace(URL_RE, "[adresse interne]").replace(IP_RE, "[adresse interne]").replace(CHEMIN_RE, "[fichier]"))
  : s);

/**
 * Nom public d'un modèle : « /home/x/modeles/gpt-oss-20b-Q4_K_M.gguf » → « gpt-oss-20b-Q4_K_M » ;
 * « qwen3:14b » reste « qwen3:14b ». Jamais de chemin ni de nom de machine.
 */
export function nomModele(m) {
  if (typeof m !== "string") return m;
  const base = m.split(/[\\/]/).filter(Boolean).pop() ?? m;
  return masquerMachines(base.replace(/\.(gguf|bin|safetensors)$/i, ""));
}

/** État des modèles sans URL, IP ni chemin : chaque machine n'est désignée que par son rôle (modèle principal, relecteur…). */
export function publicStatus(ai) {
  if (!isPublic() || !ai) return ai;
  return {
    ...ai,
    reason: scrub(ai.reason),
    routes: Object.fromEntries(Object.entries(ai.routes ?? {}).map(([a, n]) => [a, scrub(n)])),
    ...(ai.model !== undefined && { model: nomModele(ai.model) }),
    endpoints: ai.endpoints.map(({ url, host, ...e }) => ({
      ...e,
      name: scrub(e.name),
      ...(e.model !== undefined && { model: nomModele(e.model) }),
      lastError: scrub(e.lastError),
      events: (e.events ?? []).map((ev) => ({ ...ev, msg: scrub(ev.msg) })),
    })),
  };
}

/** Modèles installés par machine : rôle et noms de modèles seulement (ni URL, ni chemin de fichier). */
export const publicModels = (list) => (isPublic() && Array.isArray(list)
  ? list.map(({ url, ...m }) => ({
    ...m,
    name: scrub(m.name),
    ...(m.wanted !== undefined && { wanted: nomModele(m.wanted) }),
    ...(m.models !== undefined && { models: Array.isArray(m.models) ? [...new Set(m.models.map(nomModele))] : m.models }),
    ...(m.error !== undefined && { error: scrub(m.error) }),
  }))
  : list);

const publicRun = (run) => {
  if (!run || typeof run !== "object") return run;
  const { hosts, ...rest } = run;
  return { ...rest, reason: scrub(rest.reason), ...(rest.served_by && { served_by: rest.served_by.map(scrub) }) };
};

/** Rapport sans adresses internes. Le contenu du document (résultats des agents) n'est pas touché. */
export function publicReport(report) {
  if (!isPublic() || !report) return report;
  const runs = Object.fromEntries(Object.entries(report.runs ?? {}).map(([k, v]) => [k, publicRun(v)]));
  const frugalite = report.frugalite && {
    ...report.frugalite,
    serveurs: (report.frugalite.serveurs ?? []).map(scrub),
    donnees_envoyees_hors_machine: scrub(report.frugalite.donnees_envoyees_hors_machine),
  };
  return { ...report, ai: publicStatus(report.ai), runs, ...(frugalite && { frugalite }) };
}

/** Événement SSE sans adresses internes. */
export function publicEvent(e) {
  if (!isPublic()) return e;
  if (e.type === "done") return { ...e, report: publicReport(e.report) };
  if (e.type === "agent_done") return publicRun(e);
  if (e.type === "error") return { ...e, message: scrub(e.message) };
  return e;
}

/** Fiche Surfrider : seul le bloc « run » peut porter des adresses. */
export function publicFiche(r) {
  if (!isPublic() || !r) return r;
  return { ...r, run: publicRun(r.run) };
}
