// Maquette LOCALE de l'API des comptes (contrat comptes, section 3) pour tester les pages du web sans le
// vrai backend. Sert /api/compte/*, /api/admin/comptes*, le minimum de /api/fiches/* et /api/ia/rapport, et
// relaie tout le reste vers `next start` (comme NPM en production : une seule origine, le cookie suit).
//   node web/test/maquette-comptes.mjs   (MAQUETTE_PORT=8080, NEXT_URL=http://127.0.0.1:3000)
// Données en mémoire, rien n'est écrit nulle part. Comptes : admin-surfrider / equipe-plage / surfeur-anglet,
// mot de passe « motdepasse10 » pour tous.
/* eslint-disable @typescript-eslint/no-unused-vars -- déstructuration pour retirer des champs des réponses */
import http from "node:http";
import { randomBytes, randomUUID } from "node:crypto";

const PORT = Number(process.env.MAQUETTE_PORT || 8080);
const NEXT = process.env.NEXT_URL || "http://127.0.0.1:3000";
const MDP = "motdepasse10";

const comptes = new Map();
const ajouter = (pseudo, role, mdp = MDP) => {
  const c = { id: randomUUID(), pseudo, role, mdp, cree_le: "2026-11-02T09:00:00.000Z", derniere_connexion: null };
  comptes.set(c.id, c);
  return c;
};
ajouter("admin-surfrider", "admin");
ajouter("equipe-plage", "equipe");
ajouter("surfeur-anglet", "surfeur");

const sessionsCnx = new Map(); // jeton → compte_id
const jetonsPerso = new Map(); // compte_id → jeton
const fiche = (id, compte_id, appareil, extra = {}) => ({
  id, compte_id, appareil, pseudo: null, spot_id: "cavaliers", spot_nom: "Les Cavaliers", ville: "Anglet", date: "2026-11-28",
  heure_debut: "09:00", heure_fin: "11:00", duree_min: 120, discipline: "surf", frequentation: { pratiquants: 20 }, produits: ["creme_solaire"],
  pollution: { dechets: true, eau_trouble: true }, commentaire: null, conditions: null, source: "web", statut: "verifiee", cree_le: "2026-11-28T12:00:00Z", ...extra,
});
const surfeur = [...comptes.values()].find((c) => c.role === "surfeur");
const fiches = [
  fiche("f-compte-1", surfeur.id, null, { symptomes: { gastro: true, orl: false, autre: "mal de tête" } }),
  fiche("f-compte-2", surfeur.id, null, { spot_id: "vvf", spot_nom: "VVF", date: "2026-11-20", duree_min: 90, pollution: {} }),
  fiche("f-appareil-1", null, "appareil-test-0000000001", { date: "2026-11-10" }),
  fiche("f-appareil-2", null, "appareil-test-0000000001", { date: "2026-11-11" }),
  fiche("f-curl", null, null, { source: "curl", statut: "non_verifiee", date: "2026-11-30" }),
];
const journal = [];

const publique = ({ compte_id, appareil, symptomes, ...f }) => f;
const lireCorps = (req) => new Promise((ok) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => { try { ok(d ? JSON.parse(d) : {}); } catch { ok({}); } }); });
const cookie = (req) => Object.fromEntries((req.headers.cookie || "").split(/;\s*/).filter(Boolean).map((p) => { const i = p.indexOf("="); return [p.slice(0, i), decodeURIComponent(p.slice(i + 1))]; }));
const compteDe = (req) => {
  const id = sessionsCnx.get(cookie(req).surf_session);
  if (id && comptes.has(id)) return comptes.get(id);
  const auth = req.headers.authorization?.replace(/^Bearer /, "");
  if (auth) for (const [cid, j] of jetonsPerso) if (j === auth) return comptes.get(cid);
  return null;
};
const pub = ({ mdp, derniere_connexion, ...c }) => c;
function envoyer(res, status, corps, entetes = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", ...entetes });
  res.end(corps === undefined ? "" : JSON.stringify(corps));
}
const ouvrir = (res, c, status, corps) => {
  const j = randomBytes(32).toString("base64url");
  sessionsCnx.set(j, c.id);
  c.derniere_connexion = new Date().toISOString();
  envoyer(res, status, corps, { "Set-Cookie": `surf_session=${j}; HttpOnly; SameSite=Lax; Path=/` });
};
const exiger = (res, c, role) => {
  if (!c) return envoyer(res, 401, { error: "Connexion requise.", code: "connexion_requise" }), false;
  const rang = { surfeur: 0, equipe: 1, admin: 2 };
  if (rang[c.role] < rang[role]) return envoyer(res, 403, { error: "Accès réservé.", code: "role_insuffisant" }), false;
  return true;
};

async function api(req, res, url) {
  const m = req.method, p = url.pathname, c = compteDe(req);
  journal.push({ m, p, compte: c?.pseudo ?? null, appareil: req.headers["x-appareil"] ?? null, interne: req.headers["x-surf-interne"] ?? null });
  const corps = m === "GET" || m === "HEAD" ? {} : await lireCorps(req);

  if (p === "/__journal") return envoyer(res, 200, journal);
  if (p === "/api/compte/inscription" && m === "POST") {
    if (!/^[\p{L}\p{N}_.-]{3,30}$/u.test(corps.pseudo || "")) return envoyer(res, 400, { error: "Inscription invalide.", code: "invalide", details: ["pseudo : 3 à 30 caractères"] });
    if ([...comptes.values()].some((x) => x.pseudo.toLowerCase() === corps.pseudo.toLowerCase())) return envoyer(res, 409, { error: "Ce pseudo est déjà pris.", code: "pseudo_pris" });
    if ((corps.mot_de_passe || "").length < 10) return envoyer(res, 400, { error: "Inscription invalide.", code: "invalide", details: ["mot_de_passe : 10 caractères au moins"] });
    const n = ajouter(corps.pseudo, "surfeur", corps.mot_de_passe);
    return ouvrir(res, n, 201, { compte: pub(n) });
  }
  if (p === "/api/compte/connexion" && m === "POST") {
    const n = [...comptes.values()].find((x) => x.pseudo.toLowerCase() === String(corps.pseudo).toLowerCase() && x.mdp === corps.mot_de_passe);
    return n ? ouvrir(res, n, 200, { compte: pub(n) }) : envoyer(res, 401, { error: "Pseudo ou mot de passe incorrect.", code: "identifiants_incorrects" });
  }
  if (p === "/api/compte/deconnexion" && m === "POST") {
    sessionsCnx.delete(cookie(req).surf_session);
    return envoyer(res, 204, undefined, { "Set-Cookie": "surf_session=; Max-Age=0; Path=/" });
  }
  if (p === "/api/compte/deconnexion-partout" && m === "POST") {
    if (!exiger(res, c, "surfeur")) return;
    for (const [j, id] of sessionsCnx) if (id === c.id) sessionsCnx.delete(j);
    return envoyer(res, 204, undefined, { "Set-Cookie": "surf_session=; Max-Age=0; Path=/" });
  }
  if (p === "/api/compte/moi") return c ? envoyer(res, 200, { compte: pub(c) }) : envoyer(res, 401, { error: "Non connecté.", code: "connexion_requise" });
  if (p === "/api/compte/mot-de-passe" && m === "POST") {
    if (!exiger(res, c, "surfeur")) return;
    if (corps.actuel !== c.mdp) return envoyer(res, 403, { error: "Mot de passe incorrect.", code: "mot_de_passe_incorrect" });
    c.mdp = corps.nouveau;
    return envoyer(res, 204);
  }
  if (p === "/api/compte" && m === "DELETE") {
    if (!exiger(res, c, "surfeur")) return;
    if (corps.mot_de_passe !== c.mdp) return envoyer(res, 403, { error: "Mot de passe incorrect.", code: "mot_de_passe_incorrect" });
    comptes.delete(c.id);
    return envoyer(res, 204, undefined, { "Set-Cookie": "surf_session=; Max-Age=0; Path=/" });
  }
  if (p === "/api/compte/rattachables") {
    if (!exiger(res, c, "surfeur")) return;
    return envoyer(res, 200, { nombre: fiches.filter((f) => !f.compte_id && f.appareil && f.appareil === req.headers["x-appareil"]).length });
  }
  if (p === "/api/compte/rattacher" && m === "POST") {
    if (!exiger(res, c, "surfeur")) return;
    let n = 0;
    for (const f of fiches) if (!f.compte_id && f.appareil && f.appareil === req.headers["x-appareil"]) { f.compte_id = c.id; n++; }
    return envoyer(res, 200, { rattachees: n });
  }
  if (p === "/api/compte/historique") {
    if (!exiger(res, c, "surfeur")) return;
    const miennes = fiches.filter((f) => f.compte_id === c.id);
    const spots = {};
    const pollutions = {};
    for (const f of miennes) {
      spots[f.spot_id] ??= { id: f.spot_id, nom: f.spot_nom, sessions: 0 };
      spots[f.spot_id].sessions++;
      for (const [k, v] of Object.entries(f.pollution)) if (v === true) pollutions[k] = (pollutions[k] ?? 0) + 1;
    }
    return envoyer(res, 200, {
      fiches: miennes.map((f) => ({ ...publique(f), ...(f.symptomes ? { symptomes: f.symptomes } : {}) })),
      stats: { sessions: miennes.length, minutes: miennes.reduce((a, f) => a + (f.duree_min ?? 0), 0), spots: Object.values(spots), pollutions },
    });
  }
  if (p === "/api/compte/jeton") {
    if (!exiger(res, c, "equipe")) return;
    if (m === "POST") { const j = `surf_${randomBytes(24).toString("base64url")}`; jetonsPerso.set(c.id, j); return envoyer(res, 201, { jeton: j, cree_le: new Date().toISOString() }); }
    if (m === "DELETE") { jetonsPerso.delete(c.id); return envoyer(res, 204); }
  }
  if (p === "/api/admin/comptes") {
    if (!exiger(res, c, "admin")) return;
    if (m === "GET") return envoyer(res, 200, { comptes: [...comptes.values()].map(({ mdp, ...x }) => ({ ...x, fiches: fiches.filter((f) => f.compte_id === x.id).length })) });
    if (m === "POST") {
      if ([...comptes.values()].some((x) => x.pseudo.toLowerCase() === String(corps.pseudo).toLowerCase())) return envoyer(res, 409, { error: "Ce pseudo est déjà pris.", code: "pseudo_pris" });
      return envoyer(res, 201, { compte: pub(ajouter(corps.pseudo, corps.role, corps.mot_de_passe)) });
    }
  }
  const mAdmin = /^\/api\/admin\/comptes\/([^/]+)$/.exec(p);
  if (mAdmin) {
    if (!exiger(res, c, "admin")) return;
    const cible = comptes.get(decodeURIComponent(mAdmin[1]));
    if (!cible) return envoyer(res, 404, { error: "Compte introuvable." });
    if (m === "PATCH") { if (corps.role) cible.role = corps.role; if (corps.mot_de_passe) cible.mdp = corps.mot_de_passe; return envoyer(res, 200, { compte: pub(cible) }); }
    if (m === "DELETE") { comptes.delete(cible.id); for (const f of fiches) if (f.compte_id === cible.id) f.compte_id = null; return envoyer(res, 204); }
  }

  // ── Fiches (minimum pour les pages) ──
  if (p === "/api/fiches/sessions" && m === "GET") {
    const app = url.searchParams.get("appareil");
    if (app) return envoyer(res, 200, fiches.filter((f) => f.appareil === app && req.headers["x-appareil"] === app).map(publique));
    return envoyer(res, 200, fiches.map(publique));
  }
  if (p === "/api/fiches/sessions" && m === "POST") {
    const f = fiche(randomUUID(), c?.id ?? null, corps.appareil_id ?? null, { ...corps, spot_nom: corps.spot_id });
    fiches.push(f);
    return envoyer(res, 201, publique(f));
  }
  const mFiche = /^\/api\/fiches\/sessions\/([^/]+)(\/verifier|\/symptomes)?$/.exec(p);
  if (mFiche) {
    const f = fiches.find((x) => x.id === decodeURIComponent(mFiche[1]));
    if (!f) return envoyer(res, 404, { error: "Fiche introuvable." });
    if (!mFiche[2] && m === "GET") return envoyer(res, 200, publique(f));
    if (!mFiche[2] && m === "DELETE") {
      const proprio = (c && f.compte_id === c.id) || (f.appareil && f.appareil === req.headers["x-appareil"]);
      if (!proprio) return envoyer(res, 403, { error: "Seul le propriétaire peut supprimer cette fiche." });
      fiches.splice(fiches.indexOf(f), 1);
      return envoyer(res, 204);
    }
    if (mFiche[2] === "/verifier") { if (!exiger(res, c, "admin")) return; f.statut = "verifiee"; return envoyer(res, 200, publique(f)); }
    if (mFiche[2] === "/symptomes") { f.symptomes = corps; return envoyer(res, 201, { ok: true }); }
  }
  if (p === "/api/fiches/stats") return envoyer(res, 200, {
    sessions: fiches.length, heures_dans_l_eau: 9.5, non_verifiees: 1, demo: 10,
    par_spot: [{ id: "cavaliers", nom: "Les Cavaliers", ville: "Anglet", sessions: 4, heures: 8, dechets: 3, eau_trouble: 2, odeur: 0, mousse_ou_irisation: 1 }],
    par_mois: [{ mois: "2026-10", sessions: 2, heures: 3 }, { mois: "2026-11", sessions: 3, heures: 6.5 }],
  });
  if (p.startsWith("/api/fiches/spots")) return envoyer(res, 200, p === "/api/fiches/spots" ? [] : null);
  if (p === "/api/fiches/export.csv") { if (!exiger(res, c, "admin")) return; res.writeHead(200, { "Content-Type": "text/csv" }); return res.end("id;spot\n"); }
  if (p === "/api/ia/rapport") {
    if (!exiger(res, c, "equipe")) return;
    res.writeHead(200, { "Content-Type": "text/markdown", "X-Rapport-Id": "r1" });
    return res.end("# Rapport (maquette)\n\nDeux spots suivis.");
  }
  return envoyer(res, 404, { error: "Route absente de la maquette." });
}

http.createServer((req, res) => {
  const url = new URL(req.url, "http://maquette");
  if (url.pathname.startsWith("/api/") || url.pathname === "/__journal") return void api(req, res, url).catch((e) => envoyer(res, 500, { error: String(e) }));
  // Tout le reste : relais vers Next (même origine, comme NPM).
  const cible = new URL(req.url, NEXT);
  const p = http.request(cible, { method: req.method, headers: { ...req.headers, host: cible.host } }, (r) => {
    res.writeHead(r.statusCode, r.headers);
    r.pipe(res);
  });
  p.on("error", (e) => envoyer(res, 502, { error: `Next injoignable : ${e.message}` }));
  req.pipe(p);
}).listen(PORT, () => console.log(`[maquette] http://127.0.0.1:${PORT} → ${NEXT}`));
