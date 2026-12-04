// Comptes et rôles (lot 2) : inscription, connexion, cookie surf_session, expiration glissante, déconnexions,
// mot de passe, suppression (anonymiser / supprimer), rattachement, historique, jeton personnel, droits par rôle
// sur chaque route du contrat, anti-CSRF, limites, CORS de dev, compte admin initial, migration.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const ici = path.dirname(fileURLToPath(import.meta.url));
let server, base, mod, db, comptes;
const SITE = "https://surfrider-app.nirox-server.com";
const MAITRE = "jeton-maitre-de-test";
const ADMIN_MDP = "mot-de-passe-admin-initial";
const MDP = "un-mot-de-passe-solide";

before(async () => {
  Object.assign(process.env, {
    SURF_QUIET: "1", SURF_OFFLINE: "1", SURF_DB: ":memory:", SURF_PUBLIC: "1",
    SURF_ADMIN_TOKEN: MAITRE, SURF_ADMIN_PASSWORD: ADMIN_MDP,
    SURF_RATE_LIGHT: "1000/1m", SURF_RATE_FICHES: "1000/1m",
    SURF_RATE_CONNEXION: "4/1m", SURF_RATE_INSCRIPTION: "3/1m",
    SURF_TRUST_PROXY: "1",
  });
  delete process.env.SURF_ADMIN_PSEUDO;
  mod = await import("../src/server.js");
  db = mod.db;
  comptes = mod.comptes;
  await new Promise((ok) => (server = mod.app.listen(0, "127.0.0.1", ok)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); server.closeAllConnections(); });

let n = 0;
const ip = () => `198.19.${Math.floor(++n / 250)}.${n % 250}`;
let p = 0;
const pseudo = (prefixe = "surfeur") => `${prefixe}-${++p}`;
const NAVIGATEUR = { Origin: SITE, "Sec-Fetch-Site": "same-origin" };

/** Requête comme le navigateur du site (Origin du site sur les écritures) ; renvoie statut, JSON, cookie. */
async function api(chemin, { method = "GET", body, cookie, headers = {}, from = ip(), navigateur = method !== "GET" } = {}) {
  const r = await fetch(base + chemin, {
    method,
    headers: {
      "X-Forwarded-For": from, ...(navigateur && NAVIGATEUR), ...(cookie && { Cookie: `surf_session=${cookie}` }),
      ...(body !== undefined && { "Content-Type": "application/json" }), ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const texte = await r.text();
  let json = null;
  try { json = texte ? JSON.parse(texte) : null; } catch { /* texte (CSV, Markdown…) */ }
  const setCookie = r.headers.getSetCookie();
  const c = setCookie.map((l) => /^surf_session=([^;]*)/.exec(l)?.[1]).find((v) => v !== undefined);
  return { status: r.status, json, texte, setCookie, cookie: c, headers: r.headers };
}

/** Nouveau compte surfeur connecté : { compte, cookie, pseudo }. */
async function inscrire(nom = pseudo(), mdp = MDP) {
  const r = await api("/api/compte/inscription", { method: "POST", body: { pseudo: nom, mot_de_passe: mdp } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return { compte: r.json.compte, cookie: r.cookie, pseudo: nom };
}
/** Compte d'un rôle donné (créé directement en base), connecté par l'API. */
async function compteRole(role) {
  const { hacherMotDePasse } = await import("../src/comptes/secrets.js");
  const nom = pseudo(role);
  const c = comptes.creer({ pseudo: nom, ...(await hacherMotDePasse(MDP)), role });
  const r = await api("/api/compte/connexion", { method: "POST", body: { pseudo: nom, mot_de_passe: MDP } });
  assert.equal(r.status, 200);
  return { compte: comptePub(c), cookie: r.cookie, pseudo: nom };
}
const comptePub = (c) => ({ id: c.id, pseudo: c.pseudo, role: c.role, cree_le: c.cree_le });
const fiche = (extra = {}) => ({ spot_id: "anglet-les-cavaliers", date: "2026-12-01", duree_min: 60, pollution: { dechets: true }, ...extra });
const appareil = () => `appareil_${String(++p).padStart(4, "0")}_0123456789abcdef`;
const ligneSession = (id) => db.db.prepare("SELECT * FROM sessions WHERE id = ?").get(id);

// ───────────────────────── Inscription, connexion, cookie ─────────────────────────

test("inscription : 201 { compte } surfeur + cookie HttpOnly SameSite=Lax 30 j ; jamais de hash ni de mot de passe", async () => {
  const nom = pseudo("Léa");
  const r = await api("/api/compte/inscription", { method: "POST", body: { pseudo: nom, mot_de_passe: MDP } });
  assert.equal(r.status, 201);
  assert.deepEqual(Object.keys(r.json), ["compte"]);
  assert.deepEqual(Object.keys(r.json.compte).sort(), ["cree_le", "id", "pseudo", "role"]);
  assert.equal(r.json.compte.pseudo, nom);
  assert.equal(r.json.compte.role, "surfeur");
  const ligne = r.setCookie.find((l) => l.startsWith("surf_session="));
  assert.match(ligne, /^surf_session=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000$/, "pas de Secure hors production");
  assert.ok(!r.texte.includes(MDP) && !/hash|sel|jeton/.test(r.texte));
  const enBase = comptes.parId(r.json.compte.id);
  assert.ok(enBase.mdp_hash.length === 128 && enBase.mdp_sel.length === 32 && !JSON.stringify(enBase).includes(MDP));
  const session = db.db.prepare("SELECT * FROM sessions_connexion WHERE compte_id = ?").get(r.json.compte.id);
  assert.notEqual(session.jeton_hash, r.cookie, "le cookie est stocké haché");
  assert.equal(session.jeton_hash.length, 64);
});

test("inscription : pseudo unique sans casse (accents compris), formats refusés en français", async () => {
  const nom = pseudo("Éloïse");
  await inscrire(nom);
  for (const autre of [nom.toUpperCase(), nom.toLowerCase()]) {
    const r = await api("/api/compte/inscription", { method: "POST", body: { pseudo: autre, mot_de_passe: MDP } });
    assert.equal(r.status, 409, autre);
    assert.equal(r.json.code, "pseudo_pris");
    assert.match(r.json.error, /déjà pris/);
  }
  for (const [corps, motif] of [
    [{ pseudo: "ab", mot_de_passe: MDP }, /pseudo/],
    [{ pseudo: "a".repeat(31), mot_de_passe: MDP }, /pseudo/],
    [{ pseudo: "avec espace", mot_de_passe: MDP }, /pseudo/],
    [{ pseudo: "<script>", mot_de_passe: MDP }, /pseudo/],
    [{ pseudo: pseudo(), mot_de_passe: "court" }, /10 caractères/],
    [{ pseudo: pseudo(), mot_de_passe: "x".repeat(201) }, /200 caractères/],
    [{ pseudo: pseudo(), mot_de_passe: MDP, role: "admin" }, /role/],
  ]) {
    const r = await api("/api/compte/inscription", { method: "POST", body: corps });
    assert.equal(r.status, 400, JSON.stringify(corps));
    assert.equal(r.json.code, "invalide");
    assert.match(r.json.details.join(" "), motif);
  }
  assert.equal((await inscrire(`${pseudo("x")}_ok.ñ-2`)).compte.role, "surfeur", "lettres accentuées, chiffres, _ . -");
});

test("connexion : 200 + cookie ; « Pseudo ou mot de passe incorrect » que le pseudo existe ou non, en un temps comparable", async () => {
  const { pseudo: nom, compte } = await inscrire();
  const ok = await api("/api/compte/connexion", { method: "POST", body: { pseudo: nom.toUpperCase(), mot_de_passe: MDP } });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json, { compte });
  assert.ok(ok.cookie);
  const mauvais = await api("/api/compte/connexion", { method: "POST", body: { pseudo: nom, mot_de_passe: "pas-le-bon-mdp" } });
  const inconnu = await api("/api/compte/connexion", { method: "POST", body: { pseudo: "personne-ici", mot_de_passe: "pas-le-bon-mdp" } });
  const invalide = await api("/api/compte/connexion", { method: "POST", body: { pseudo: "x y", mot_de_passe: "pas-le-bon-mdp" } });
  for (const r of [mauvais, inconnu, invalide]) {
    assert.equal(r.status, 401);
    assert.deepEqual(r.json, { error: "Pseudo ou mot de passe incorrect.", code: "identifiants_incorrects" });
    assert.equal(r.cookie, undefined);
  }
  // Même calcul scrypt dans les deux cas : médianes du même ordre (un pseudo inconnu ne répond pas « tout de suite »).
  const duree = async (corps) => { const t0 = performance.now(); await api("/api/compte/connexion", { method: "POST", body: corps }); return performance.now() - t0; };
  const med = (l) => l.sort((a, b) => a - b)[1];
  const existe = [], absent = [];
  for (let i = 0; i < 3; i++) {
    existe.push(await duree({ pseudo: nom, mot_de_passe: "pas-le-bon-mdp" }));
    absent.push(await duree({ pseudo: `absent-${i}`, mot_de_passe: "pas-le-bon-mdp" }));
  }
  assert.ok(med(absent) > med(existe) * 0.5 && med(absent) < med(existe) * 2, `existe ${med(existe)} ms, absent ${med(absent)} ms`);
  assert.equal((await api("/api/compte/connexion", { method: "POST", body: { pseudo: nom } })).status, 400);
});

test("moi : 200 { compte } avec le cookie, 401 connexion_requise sans ; le jeton maître donne un admin synthétique", async () => {
  const { compte, cookie } = await inscrire();
  assert.deepEqual((await api("/api/compte/moi", { cookie })).json, { compte });
  const anonyme = await api("/api/compte/moi");
  assert.equal(anonyme.status, 401);
  assert.equal(anonyme.json.code, "connexion_requise");
  assert.equal((await api("/api/compte/moi", { cookie: "A".repeat(43) })).status, 401, "cookie inconnu");
  assert.equal((await api("/api/compte/moi", { cookie: "pas-un-jeton" })).status, 401);
  const maitre = await api("/api/compte/moi", { headers: { "X-Surf-Admin": MAITRE } });
  assert.deepEqual(maitre.json, { compte: { id: "jeton-maitre", pseudo: "jeton maître", role: "admin", cree_le: null } });
  // Le jeton maître n'est pas un compte : pas d'historique ni de jeton personnel à son nom.
  const h = await api("/api/compte/historique", { headers: { "X-Surf-Admin": MAITRE } });
  assert.equal(h.status, 403);
  assert.equal(h.json.code, "compte_requis");
});

test("expiration : session expirée = 401 et ligne supprimée ; durée glissante renouvelée au plus une fois par heure", async () => {
  const { compte, cookie } = await inscrire();
  const ech = () => db.db.prepare("SELECT expire_le FROM sessions_connexion WHERE compte_id = ?").get(compte.id)?.expire_le;
  const { versSqlite, dureeSessionMs } = await import("../src/comptes/comptes.js");
  // Juste après la connexion : pas de nouvelle écriture ni de nouveau cookie.
  const avant = ech();
  const r1 = await api("/api/compte/moi", { cookie });
  assert.equal(r1.cookie, undefined);
  assert.equal(ech(), avant);
  // Échéance vieille de 2 h : prolongée à 30 j, nouveau cookie (même valeur, nouveau Max-Age).
  db.db.prepare("UPDATE sessions_connexion SET expire_le = ? WHERE compte_id = ?").run(versSqlite(Date.now() + dureeSessionMs("surfeur") - 2 * 3600_000), compte.id);
  const r2 = await api("/api/compte/moi", { cookie });
  assert.equal(r2.cookie, cookie);
  assert.match(r2.setCookie[0], /Max-Age=2592000/);
  assert.ok(Date.parse(ech().replace(" ", "T") + "Z") > Date.now() + dureeSessionMs("surfeur") - 60_000);
  assert.equal((await api("/api/compte/moi", { cookie })).cookie, undefined, "pas deux fois dans l'heure");
  // Échéance passée : refusée et effacée.
  db.db.prepare("UPDATE sessions_connexion SET expire_le = ? WHERE compte_id = ?").run(versSqlite(Date.now() - 1000), compte.id);
  assert.equal((await api("/api/compte/moi", { cookie })).status, 401);
  assert.equal(ech(), undefined);
});

test("équipe et admin : session de 12 h (Max-Age=43200), raccourcie si le compte devient équipe", async () => {
  const eq = await compteRole("equipe");
  const ligne = db.db.prepare("SELECT expire_le FROM sessions_connexion WHERE compte_id = ?").get(eq.compte.id).expire_le;
  const reste = Date.parse(ligne.replace(" ", "T") + "Z") - Date.now();
  assert.ok(reste > 11.9 * 3600_000 && reste <= 12 * 3600_000);
  const admin = await api("/api/compte/connexion", { method: "POST", body: { pseudo: "admin-surfrider", mot_de_passe: ADMIN_MDP } });
  assert.match(admin.setCookie[0], /Max-Age=43200/);
  // Un surfeur promu équipe : sa session de 30 j est ramenée à 12 h à la requête suivante.
  const s = await inscrire();
  comptes.changerRole(s.compte.id, "equipe");
  const r = await api("/api/compte/moi", { cookie: s.cookie });
  assert.equal(r.json.compte.role, "equipe");
  assert.match(r.setCookie[0], /Max-Age=43200/);
});

test("cookie : attribut Secure en production seulement", async () => {
  const { poserCookie, effacerCookie } = await import("../src/comptes/comptes.js");
  const faux = () => { const l = []; return { l, append: (k, v) => l.push(`${k}: ${v}`) }; };
  const save = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    const a = faux(); poserCookie(a, "x".repeat(43), 3600_000); effacerCookie(a);
    assert.match(a.l[0], /; Secure$/);
    assert.match(a.l[1], /Max-Age=0; Secure$/);
    process.env.NODE_ENV = "development";
    const b = faux(); poserCookie(b, "x".repeat(43), 3600_000);
    assert.doesNotMatch(b.l[0], /Secure/);
  } finally { save === undefined ? delete process.env.NODE_ENV : (process.env.NODE_ENV = save); }
});

// ───────────────────────── Déconnexions, mot de passe ─────────────────────────

test("déconnexion : 204, cookie effacé, session fermée ; déconnexion partout : toutes les sessions du compte", async () => {
  const { pseudo: nom, cookie } = await inscrire();
  const r = await api("/api/compte/deconnexion", { method: "POST", cookie });
  assert.equal(r.status, 204);
  assert.match(r.setCookie[0], /^surf_session=; Path=\/; HttpOnly; SameSite=Lax; Max-Age=0$/);
  assert.equal((await api("/api/compte/moi", { cookie })).status, 401);
  assert.equal((await api("/api/compte/deconnexion", { method: "POST" })).status, 204, "anonyme : rien à fermer, 204 quand même");

  const c1 = (await api("/api/compte/connexion", { method: "POST", body: { pseudo: nom, mot_de_passe: MDP } })).cookie;
  const c2 = (await api("/api/compte/connexion", { method: "POST", body: { pseudo: nom, mot_de_passe: MDP } })).cookie;
  assert.equal((await api("/api/compte/moi", { cookie: c2 })).status, 200);
  assert.equal((await api("/api/compte/deconnexion-partout", { method: "POST" })).status, 401);
  assert.equal((await api("/api/compte/deconnexion-partout", { method: "POST", cookie: c1 })).status, 204);
  for (const c of [c1, c2]) assert.equal((await api("/api/compte/moi", { cookie: c })).status, 401);
});

test("mot de passe : l'actuel est vérifié ; changé, les autres sessions sont fermées, la courante reste", async () => {
  const { pseudo: nom, cookie } = await inscrire();
  const autre = (await api("/api/compte/connexion", { method: "POST", body: { pseudo: nom, mot_de_passe: MDP } })).cookie;
  const faux = await api("/api/compte/mot-de-passe", { method: "POST", cookie, body: { actuel: "pas-le-bon-mdp", nouveau: "nouveau-mot-de-passe" } });
  assert.equal(faux.status, 403);
  assert.equal(faux.json.code, "mot_de_passe_incorrect");
  assert.equal((await api("/api/compte/mot-de-passe", { method: "POST", cookie, body: { actuel: MDP, nouveau: "court" } })).status, 400);
  assert.equal((await api("/api/compte/mot-de-passe", { method: "POST", body: { actuel: MDP, nouveau: "nouveau-mot-de-passe" } })).status, 401);
  assert.equal((await api("/api/compte/mot-de-passe", { method: "POST", cookie, body: { actuel: MDP, nouveau: "nouveau-mot-de-passe" } })).status, 204);
  assert.equal((await api("/api/compte/moi", { cookie })).status, 200, "la session courante reste ouverte");
  assert.equal((await api("/api/compte/moi", { cookie: autre })).status, 401, "les autres sont fermées");
  assert.equal((await api("/api/compte/connexion", { method: "POST", body: { pseudo: nom, mot_de_passe: MDP } })).status, 401);
  assert.equal((await api("/api/compte/connexion", { method: "POST", body: { pseudo: nom, mot_de_passe: "nouveau-mot-de-passe" } })).status, 200);
});

// ───────────────────────── Fiches d'un compte ─────────────────────────

test("fiche créée avec un cookie valide : compte_id renseigné (jamais exposé) ; pas pour un jeton, curl -d, ni un autre site", async () => {
  const { compte, cookie } = await inscrire();
  const web = await api("/api/fiches/sessions", { method: "POST", cookie, body: fiche() });
  assert.equal(web.status, 201);
  assert.equal(web.json.statut, "verifiee", "règle Origin inchangée : depuis le site = vérifiée");
  assert.ok(!("compte_id" in web.json) && !web.texte.includes(compte.id));
  assert.equal(ligneSession(web.json.id).compte_id, compte.id);
  // Écriture venue d'un autre site : le cookie est ignoré (anti-CSRF), la fiche reste anonyme et non vérifiée.
  const pirate = await api("/api/fiches/sessions", { method: "POST", cookie, body: fiche(), headers: { Origin: "https://pirate.example" } });
  assert.equal(pirate.status, 201);
  assert.equal(ligneSession(pirate.json.id).compte_id, null);
  // Jeton personnel (curl) : pas de compte_id.
  const eq = await compteRole("equipe");
  const jeton = (await api("/api/compte/jeton", { method: "POST", cookie: eq.cookie })).json.jeton;
  const parJeton = await api("/api/fiches/sessions", { method: "POST", navigateur: false, body: fiche(), headers: { Authorization: `Bearer ${jeton}` } });
  assert.equal(ligneSession(parJeton.json.id).compte_id, null);
  // curl -d (écran texte) : jamais de compte.
  const curl = await fetch(`${base}/sessions`, { method: "POST", headers: { "User-Agent": "curl/8.5.0", "X-Forwarded-For": ip(), Cookie: `surf_session=${cookie}`, "Content-Type": "application/x-www-form-urlencoded" }, body: "spot=hendaye-plage&duree=30" });
  assert.equal(curl.status, 201);
  const derniere = db.db.prepare("SELECT compte_id FROM sessions WHERE source = 'curl' ORDER BY rowid DESC LIMIT 1").get();
  assert.equal(derniere.compte_id, null);
});

test("DELETE /api/fiches/sessions/:id : propriétaire par compte ou par X-Appareil, symptômes compris ; sinon 403/404", async () => {
  const a = await inscrire(), b = await inscrire();
  const app = appareil();
  const creer = async (opts) => (await api("/api/fiches/sessions", { method: "POST", body: fiche({ appareil_id: app }), ...opts })).json;
  const f1 = await creer({ cookie: a.cookie });
  assert.equal((await api(`/api/fiches/sessions/${f1.id}/symptomes`, { method: "POST", body: { consentement: true, orl: true }, headers: { "X-Appareil": app } })).status, 204);
  assert.equal((await api(`/api/fiches/sessions/${f1.id}`, { method: "DELETE" })).status, 403, "anonyme");
  const autre = await api(`/api/fiches/sessions/${f1.id}`, { method: "DELETE", cookie: b.cookie });
  assert.equal(autre.status, 403);
  assert.equal(autre.json.code, "pas_proprietaire");
  assert.equal((await api(`/api/fiches/sessions/${f1.id}`, { method: "DELETE", headers: { "X-Appareil": appareil() } })).status, 403, "autre appareil");
  assert.equal((await api(`/api/fiches/sessions/${f1.id}`, { method: "DELETE", cookie: a.cookie })).status, 204);
  assert.equal(ligneSession(f1.id), undefined);
  assert.equal(db.db.prepare("SELECT COUNT(*) AS n FROM symptomes WHERE session_id = ?").get(f1.id).n, 0);
  assert.equal((await api(`/api/fiches/sessions/${f1.id}`, { method: "DELETE", cookie: a.cookie })).status, 404);
  // Fiche anonyme : l'appareil créateur la supprime.
  const f2 = await creer({});
  const pirate = await api(`/api/fiches/sessions/${f2.id}`, { method: "DELETE", headers: { "X-Appareil": app, Origin: "https://pirate.example" } });
  assert.equal(pirate.status, 403);
  assert.equal(pirate.json.code, "origine_refusee");
  assert.equal((await api(`/api/fiches/sessions/${f2.id}`, { method: "DELETE", headers: { "X-Appareil": app } })).status, 204);
  // Fiche de démo : à personne.
  const demo = db.createSession({ spot_id: "hendaye-plage", date: "2026-11-01", client_uuid: "demo-suppr" }, { source: "demo", statut: "verifiee" }).session;
  assert.equal((await api(`/api/fiches/sessions/${demo.id}`, { method: "DELETE", cookie: a.cookie })).status, 403);
});

test("rattachement : fiches de l'appareil sans compte comptées puis rattachées au compte, une seule fois", async () => {
  const app = appareil();
  for (let i = 0; i < 2; i++) await api("/api/fiches/sessions", { method: "POST", body: fiche({ appareil_id: app }) });
  const { cookie, compte } = await inscrire();
  await api("/api/fiches/sessions", { method: "POST", cookie, body: fiche({ appareil_id: app }) }); // déjà au compte
  const h = { "X-Appareil": app };
  assert.equal((await api("/api/compte/rattachables", { headers: h })).status, 401);
  assert.deepEqual((await api("/api/compte/rattachables", { cookie, headers: h })).json, { nombre: 2 });
  const bad = await api("/api/compte/rattachables", { cookie, headers: { "X-Appareil": "court" } });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.code, "appareil_invalide");
  assert.deepEqual((await api("/api/compte/rattacher", { method: "POST", cookie, headers: h })).json, { rattachees: 2 });
  assert.deepEqual((await api("/api/compte/rattachables", { cookie, headers: h })).json, { nombre: 0 });
  assert.deepEqual((await api("/api/compte/rattacher", { method: "POST", cookie, headers: h })).json, { rattachees: 0 });
  assert.equal((await api("/api/compte/historique", { cookie })).json.fiches.length, 3);
  assert.equal(db.db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE compte_id = ?").get(compte.id).n, 3);
});

test("historique : ses fiches, ses symptômes (à lui seul), ses stats ; ni appareil_id ni compte_id", async () => {
  const a = await inscrire(), b = await inscrire();
  const app = appareil();
  const f1 = (await api("/api/fiches/sessions", { method: "POST", cookie: a.cookie, body: fiche({ appareil_id: app, duree_min: 90, pollution: { dechets: true, eau_trouble: true } }) })).json;
  await api("/api/fiches/sessions", { method: "POST", cookie: a.cookie, body: fiche({ spot_id: "hendaye-plage", date: "2026-11-20", duree_min: 30, pollution: { odeur: true } }) });
  await api("/api/fiches/sessions", { method: "POST", cookie: b.cookie, body: fiche() });
  await api(`/api/fiches/sessions/${f1.id}/symptomes`, { method: "POST", body: { consentement: true, gastro: true, autre: "fatigue" }, headers: { "X-Appareil": app } });
  const r = await api("/api/compte/historique", { cookie: a.cookie });
  assert.equal(r.status, 200);
  assert.equal(r.json.fiches.length, 2);
  assert.equal(r.json.fiches[0].id, f1.id, "plus récente d'abord");
  assert.deepEqual(r.json.fiches[0].symptomes, {
    orl: false, gastro: true, irritation: false, conjonctivite: false, autre: "fatigue", declare_le: r.json.fiches[0].symptomes.declare_le,
  });
  assert.ok(!("symptomes" in r.json.fiches[1]), "pas de symptômes déclarés : pas de clé");
  const { spots, ...stats } = r.json.stats;
  assert.deepEqual(stats, { sessions: 2, minutes: 120, pollutions: { dechets: 1, eau_trouble: 1, odeur: 1, mousse_ou_irisation: 0 } });
  assert.deepEqual(spots.map((x) => `${x.id}:${x.sessions}`).sort(), ["anglet-les-cavaliers:1", "hendaye-plage:1"]);
  assert.deepEqual(Object.keys(spots[0]).sort(), ["id", "nom", "sessions"]);
  assert.doesNotMatch(r.texte, /appareil|compte_id|client_uuid/);
  assert.ok(!r.texte.includes(app));
  // Les symptômes ne sont visibles que de leur auteur.
  const hb = await api("/api/compte/historique", { cookie: b.cookie });
  assert.equal(hb.json.fiches.length, 1);
  assert.doesNotMatch(hb.texte, /fatigue|gastro/);
  assert.doesNotMatch((await api(`/api/fiches/sessions/${f1.id}`)).texte, /fatigue|gastro|symptomes/);
  assert.equal((await api("/api/compte/historique")).status, 401);
});

test("suppression du compte : mot de passe exigé ; « anonymiser » garde les fiches sans compte ni appareil, symptômes supprimés", async () => {
  const { cookie, compte } = await inscrire();
  const app = appareil();
  const f = (await api("/api/fiches/sessions", { method: "POST", cookie, body: fiche({ appareil_id: app }) })).json;
  await api(`/api/fiches/sessions/${f.id}/symptomes`, { method: "POST", body: { consentement: true, orl: true }, headers: { "X-Appareil": app } });
  const faux = await api("/api/compte", { method: "DELETE", cookie, body: { mot_de_passe: "pas-le-bon-mdp", fiches: "anonymiser" } });
  assert.equal(faux.status, 403);
  assert.equal(faux.json.code, "mot_de_passe_incorrect");
  assert.equal((await api("/api/compte", { method: "DELETE", cookie, body: { mot_de_passe: MDP, fiches: "garder" } })).status, 400);
  assert.equal((await api("/api/compte", { method: "DELETE", body: { mot_de_passe: MDP, fiches: "anonymiser" } })).status, 401);
  const r = await api("/api/compte", { method: "DELETE", cookie, body: { mot_de_passe: MDP, fiches: "anonymiser" } });
  assert.equal(r.status, 204);
  assert.match(r.setCookie[0], /Max-Age=0/);
  const ligne = ligneSession(f.id);
  assert.ok(ligne, "la fiche reste (anonyme)");
  assert.equal(ligne.compte_id, null);
  assert.equal(ligne.appareil_id, null);
  assert.equal(db.db.prepare("SELECT COUNT(*) AS n FROM symptomes WHERE session_id = ?").get(f.id).n, 0);
  assert.equal(comptes.parId(compte.id), undefined);
  assert.equal(db.db.prepare("SELECT COUNT(*) AS n FROM sessions_connexion WHERE compte_id = ?").get(compte.id).n, 0);
  assert.equal((await api("/api/compte/moi", { cookie })).status, 401);
});

test("suppression du compte : « supprimer » efface ses fiches et leurs symptômes, pas celles des autres", async () => {
  const { cookie, compte } = await inscrire();
  const autre = await inscrire();
  const app = appareil();
  const f = (await api("/api/fiches/sessions", { method: "POST", cookie, body: fiche({ appareil_id: app }) })).json;
  const g = (await api("/api/fiches/sessions", { method: "POST", cookie: autre.cookie, body: fiche() })).json;
  await api(`/api/fiches/sessions/${f.id}/symptomes`, { method: "POST", body: { consentement: true, orl: true }, headers: { "X-Appareil": app } });
  assert.equal((await api("/api/compte", { method: "DELETE", cookie, body: { mot_de_passe: MDP, fiches: "supprimer" } })).status, 204);
  assert.equal(ligneSession(f.id), undefined);
  assert.equal(db.db.prepare("SELECT COUNT(*) AS n FROM symptomes WHERE session_id = ?").get(f.id).n, 0);
  assert.ok(ligneSession(g.id));
  assert.equal(comptes.parId(compte.id), undefined);
});

// ───────────────────────── Jeton personnel ─────────────────────────

test("jeton personnel : équipe et admin seulement, montré une fois, stocké haché, remplacé par le suivant, supprimable", async () => {
  const s = await inscrire();
  const refus = await api("/api/compte/jeton", { method: "POST", cookie: s.cookie });
  assert.equal(refus.status, 403);
  assert.equal(refus.json.code, "role_insuffisant");
  const eq = await compteRole("equipe");
  const r = await api("/api/compte/jeton", { method: "POST", cookie: eq.cookie });
  assert.equal(r.status, 201);
  assert.deepEqual(Object.keys(r.json).sort(), ["cree_le", "jeton"]);
  assert.match(r.json.jeton, /^surf_[A-Za-z0-9_-]{43}$/);
  const enBase = comptes.parId(eq.compte.id);
  assert.notEqual(enBase.jeton_hash, r.json.jeton);
  assert.ok(!JSON.stringify(enBase).includes(r.json.jeton));
  const bearer = (j) => ({ headers: { Authorization: `Bearer ${j}` } });
  assert.deepEqual((await api("/api/compte/moi", bearer(r.json.jeton))).json, { compte: eq.compte });
  // Le suivant remplace l'ancien.
  const r2 = await api("/api/compte/jeton", { method: "POST", cookie: eq.cookie });
  assert.equal((await api("/api/compte/moi", bearer(r.json.jeton))).status, 401);
  assert.equal((await api("/api/compte/moi", bearer(r2.json.jeton))).status, 200);
  // Jamais dans une autre réponse.
  assert.ok(!(await api("/api/admin/comptes", { headers: { "X-Surf-Admin": MAITRE } })).texte.includes("jeton_hash"));
  assert.equal((await api("/api/compte/jeton", { method: "DELETE", cookie: eq.cookie })).status, 204);
  assert.equal((await api("/api/compte/moi", bearer(r2.json.jeton))).status, 401);
  // Redevenu surfeur : son jeton ne vaut plus rien.
  const r3 = await api("/api/compte/jeton", { method: "POST", cookie: eq.cookie });
  comptes.changerRole(eq.compte.id, "surfeur");
  assert.equal((await api("/api/compte/moi", bearer(r3.json.jeton))).status, 401);
});

// ───────────────────────── Droits par rôle (table de la section 2) ─────────────────────────

test("droits par rôle : chaque route réservée → 401 anonyme, 403 rôle insuffisant, accès au bon rôle", async () => {
  const surfeur = await inscrire();
  const equipe = await compteRole("equipe");
  const admin = await compteRole("admin");
  const s = (await api("/api/fiches/sessions", { method: "POST", navigateur: false, body: fiche() })).json;
  const ROUTES = [
    // [méthode, chemin, corps, rôle minimum]
    ["POST", "/api/ia/analyze?format=json", { text: "Le budget est de 1200 €.", agents: ["analyste"] }, "equipe"],
    ["POST", "/api/ia/verifier", undefined, "equipe"],
    ["GET", "/api/ia/reports/inconnu/export", undefined, "equipe"],
    ["GET", "/api/ia/knowledge?q=plage", undefined, "equipe"],
    ["POST", "/api/ia/rapport", {}, "equipe"],
    ["GET", "/api/fiches/export.csv", undefined, "admin"],
    ["POST", `/api/fiches/sessions/${s.id}/verifier`, undefined, "admin"],
    ["POST", "/api/ia/reset", {}, "admin"],
    ["GET", "/api/admin/comptes", undefined, "admin"],
  ];
  for (const [method, chemin, body, role] of ROUTES) {
    const essai = (opts) => api(chemin, { method, body, ...opts });
    const anonyme = await essai({});
    assert.equal(anonyme.status, 401, `${method} ${chemin} anonyme`);
    assert.equal(anonyme.json.code, "connexion_requise");
    const sf = await essai({ cookie: surfeur.cookie });
    assert.equal(sf.status, 403, `${method} ${chemin} surfeur`);
    assert.equal(sf.json.code, "role_insuffisant");
    const eq = await essai({ cookie: equipe.cookie });
    if (role === "admin") assert.equal(eq.status, 403, `${method} ${chemin} équipe`);
    else assert.ok(![401, 403].includes(eq.status), `${method} ${chemin} équipe : ${eq.status}`);
    for (const opts of [{ cookie: admin.cookie }, { headers: { "X-Surf-Admin": MAITRE } }]) {
      const ad = await essai(opts);
      assert.ok(![401, 403].includes(ad.status), `${method} ${chemin} admin : ${ad.status}`);
    }
  }
  // Ouvert à tous (anonyme compris) : fiches, spots, stats, Info ou intox, assistant, remplissage IA.
  for (const [method, chemin, body] of [
    ["GET", "/api/fiches/spots"], ["GET", "/api/fiches/stats"], ["GET", `/api/fiches/sessions/${s.id}`],
    ["POST", "/api/fiches/sessions", fiche()], ["GET", "/api/ia/status"],
    ["POST", "/api/ia/fiabilite", { text: "Une étude dit que 12 % des prélèvements dépassaient le seuil." }],
    ["POST", "/api/ia/chat", { document: "Texte.", demande: "Corrige." }],
    ["POST", "/api/ia/surf/session", { text: "1 h aux Cavaliers ce matin" }],
  ]) {
    const r = await api(chemin, { method, body });
    assert.ok(r.status < 300, `${method} ${chemin} anonyme : ${r.status}`);
  }
  assert.equal((await api("/api/fiches/admin/ping", { headers: { "X-Surf-Admin": MAITRE } })).status, 404, "disparue");
});

test("hors mode public, les gardes de rôle laissent tout passer (tests locaux) ; les routes de compte exigent toujours un compte", async () => {
  const save = process.env.SURF_PUBLIC;
  delete process.env.SURF_PUBLIC;
  try {
    assert.equal((await api("/api/admin/comptes", { headers: { Origin: "http://localhost:3000" } })).status, 200);
    assert.equal((await api("/api/fiches/export.csv")).status, 200);
    assert.equal((await api("/api/compte/historique")).status, 401);
    assert.equal((await api("/api/compte/moi")).status, 401);
  } finally { process.env.SURF_PUBLIC = save; }
});

// ───────────────────────── Administration des comptes ─────────────────────────

test("admin : lister (avec nombre de fiches, sans secret), créer, changer rôle et mot de passe, supprimer (fiches anonymisées)", async () => {
  const admin = await compteRole("admin");
  const opts = (o = {}) => ({ cookie: admin.cookie, ...o });
  const nom = pseudo("benevole");
  const cree = await api("/api/admin/comptes", opts({ method: "POST", body: { pseudo: nom, mot_de_passe: MDP, role: "equipe" } }));
  assert.equal(cree.status, 201);
  assert.equal(cree.json.compte.role, "equipe");
  assert.deepEqual(Object.keys(cree.json.compte).sort(), ["cree_le", "id", "pseudo", "role"]);
  assert.equal((await api("/api/admin/comptes", opts({ method: "POST", body: { pseudo: nom.toUpperCase(), mot_de_passe: MDP, role: "equipe" } }))).status, 409);
  assert.equal((await api("/api/admin/comptes", opts({ method: "POST", body: { pseudo: pseudo(), mot_de_passe: MDP, role: "chef" } }))).status, 400);
  const id = cree.json.compte.id;

  const sa = (await api("/api/compte/connexion", { method: "POST", body: { pseudo: nom, mot_de_passe: MDP } })).cookie;
  const f = (await api("/api/fiches/sessions", { method: "POST", cookie: sa, body: fiche({ appareil_id: appareil() }) })).json;
  const liste = await api("/api/admin/comptes", opts());
  assert.equal(liste.status, 200);
  const ligne = liste.json.comptes.find((c) => c.id === id);
  assert.deepEqual(Object.keys(ligne).sort(), ["cree_le", "derniere_connexion", "fiches", "id", "pseudo", "role"]);
  assert.equal(ligne.fiches, 1);
  assert.ok(ligne.derniere_connexion);
  assert.ok(liste.json.comptes.some((c) => c.pseudo === "admin-surfrider" && c.role === "admin"));
  assert.doesNotMatch(liste.texte, /mdp_|hash|sel"|jeton/);

  const role = await api(`/api/admin/comptes/${id}`, opts({ method: "PATCH", body: { role: "surfeur" } }));
  assert.equal(role.status, 200);
  assert.equal(role.json.compte.role, "surfeur");
  assert.equal((await api("/api/compte/moi", { cookie: sa })).json.compte.role, "surfeur", "rôle relu à chaque requête");
  assert.equal((await api(`/api/admin/comptes/${id}`, opts({ method: "PATCH", body: {} }))).status, 400);
  assert.equal((await api(`/api/admin/comptes/${id}`, opts({ method: "PATCH", body: { mot_de_passe: "nouveau-mot-de-passe" } }))).status, 200);
  assert.equal((await api("/api/compte/moi", { cookie: sa })).status, 401, "reset du mot de passe : sessions fermées");
  assert.equal((await api("/api/compte/connexion", { method: "POST", body: { pseudo: nom, mot_de_passe: "nouveau-mot-de-passe" } })).status, 200);
  assert.equal((await api("/api/admin/comptes/inconnu", opts({ method: "PATCH", body: { role: "equipe" } }))).status, 404);

  assert.equal((await api(`/api/admin/comptes/${id}`, opts({ method: "DELETE" }))).status, 204);
  assert.equal(comptes.parId(id), undefined);
  const l = ligneSession(f.id);
  assert.ok(l && l.compte_id === null && l.appareil_id === null, "fiches anonymisées");
  assert.equal((await api(`/api/admin/comptes/${id}`, opts({ method: "DELETE" }))).status, 404);
});

test("admin : le dernier administrateur ne peut être ni rétrogradé ni supprimé", async () => {
  const admins = db.db.prepare("SELECT id FROM comptes WHERE role = 'admin'").all().map((r) => r.id);
  const garde = admins[0];
  for (const id of admins.slice(1)) comptes.changerRole(id, "equipe");
  try {
    const h = { headers: { "X-Surf-Admin": MAITRE } };
    const r = await api(`/api/admin/comptes/${garde}`, { method: "PATCH", body: { role: "equipe" }, ...h });
    assert.equal(r.status, 409);
    assert.equal(r.json.code, "dernier_admin");
    assert.equal((await api(`/api/admin/comptes/${garde}`, { method: "DELETE", ...h })).status, 409);
  } finally { for (const id of admins.slice(1)) comptes.changerRole(id, "admin"); }
});

// ───────────────────────── Anti-CSRF, limites, CORS ─────────────────────────

test("anti-CSRF : écriture de compte refusée si Origin est présente et n'est pas le site ; sans Origin, elle passe", async () => {
  const { pseudo: nom, cookie } = await inscrire();
  const pirate = { headers: { Origin: "https://pirate.example" } };
  for (const [chemin, method, body] of [
    ["/api/compte/connexion", "POST", { pseudo: nom, mot_de_passe: MDP }],
    ["/api/compte/inscription", "POST", { pseudo: pseudo(), mot_de_passe: MDP }],
    ["/api/compte/deconnexion-partout", "POST"],
    ["/api/compte", "DELETE", { mot_de_passe: MDP, fiches: "supprimer" }],
    ["/api/admin/comptes", "POST", { pseudo: pseudo(), mot_de_passe: MDP, role: "admin" }],
  ]) {
    const r = await api(chemin, { method, body, cookie, ...pirate });
    assert.equal(r.status, 403, chemin);
    assert.deepEqual(r.json, { error: "Requête refusée : elle ne vient pas du site.", code: "origine_refusee" });
  }
  assert.equal((await api("/api/compte/moi", { cookie })).status, 200, "toujours connecté : rien n'a été fait");
  const sansOrigine = await api("/api/compte/connexion", { method: "POST", navigateur: false, body: { pseudo: nom, mot_de_passe: MDP } });
  assert.equal(sansOrigine.status, 200);
  // Une lecture d'un autre site garde le cookie (SameSite=Lax s'en charge côté navigateur).
  assert.equal((await api("/api/compte/moi", { cookie, ...pirate })).status, 200);
});

test("limites : SURF_RATE_CONNEXION et SURF_RATE_INSCRIPTION par IP, refus 429 en français", async () => {
  const from = "203.0.113.200";
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await api("/api/compte/connexion", { method: "POST", from, body: { pseudo: "personne", mot_de_passe: "pas-le-bon-mdp" } })).status);
  assert.deepEqual(codes, [401, 401, 401, 401, 429]);
  const bloque = await api("/api/compte/connexion", { method: "POST", from, body: { pseudo: "personne", mot_de_passe: "pas-le-bon-mdp" } });
  assert.match(bloque.json.error, /Trop de demandes \(connexion\) : réessayez dans/);
  assert.ok(bloque.headers.get("retry-after"));
  const from2 = "203.0.113.201";
  const ins = [];
  for (let i = 0; i < 4; i++) ins.push((await api("/api/compte/inscription", { method: "POST", from: from2, body: { pseudo: pseudo(), mot_de_passe: MDP } })).status);
  assert.deepEqual(ins, [201, 201, 201, 429]);
});

test("CORS de développement : cookie autorisé (Allow-Credentials), Authorization et X-Surf-Admin, PATCH et DELETE", async () => {
  const save = process.env.SURF_PUBLIC;
  delete process.env.SURF_PUBLIC;
  try {
    const r = await fetch(`${base}/api/compte/moi`, { method: "OPTIONS", headers: { Origin: "http://localhost:3000", "X-Forwarded-For": ip() } });
    assert.equal(r.status, 204);
    assert.equal(r.headers.get("access-control-allow-origin"), "http://localhost:3000");
    assert.equal(r.headers.get("access-control-allow-credentials"), "true");
    for (const h of ["Authorization", "X-Surf-Admin", "X-Appareil", "Content-Type"]) assert.ok(r.headers.get("access-control-allow-headers").includes(h), h);
    for (const m of ["PATCH", "DELETE"]) assert.ok(r.headers.get("access-control-allow-methods").includes(m), m);
    const autre = await fetch(`${base}/api/compte/moi`, { method: "OPTIONS", headers: { Origin: "https://pirate.example", "X-Forwarded-For": ip() } });
    assert.equal(autre.headers.get("access-control-allow-credentials"), null);
  } finally { process.env.SURF_PUBLIC = save; }
  const prod = await fetch(`${base}/api/compte/moi`, { headers: { Origin: "http://localhost:3000", "X-Forwarded-For": ip() } });
  assert.equal(prod.headers.get("access-control-allow-origin"), null, "aucun CORS en mode public");
});

// ───────────────────────── Compte admin initial ─────────────────────────

test("compte admin initial : créé au démarrage (admin-surfrider), mis à jour si le mot de passe change, idempotent", async () => {
  const admin = comptes.parPseudo("admin-surfrider");
  assert.equal(admin.role, "admin");
  const c = (await api("/api/compte/connexion", { method: "POST", body: { pseudo: "admin-surfrider", mot_de_passe: ADMIN_MDP } })).cookie;
  assert.equal(comptes.assurerAdminInitial(), "inchange");
  assert.equal((await api("/api/compte/moi", { cookie: c })).status, 200);
  assert.equal(comptes.assurerAdminInitial({ motDePasse: "un-autre-mot-de-passe" }), "mis_a_jour");
  assert.equal((await api("/api/compte/moi", { cookie: c })).status, 401, "ancien mot de passe : sessions fermées");
  comptes.changerRole(admin.id, "surfeur");
  assert.equal(comptes.assurerAdminInitial(), "mis_a_jour");
  assert.equal(comptes.parId(admin.id).role, "admin", "remis admin");
  assert.equal((await api("/api/compte/connexion", { method: "POST", body: { pseudo: "admin-surfrider", mot_de_passe: ADMIN_MDP } })).status, 200);
  // Autre pseudo par SURF_ADMIN_PSEUDO.
  assert.equal(comptes.assurerAdminInitial({ pseudo: "chef-de-plage" }), "cree");
  assert.equal(comptes.parPseudo("chef-de-plage").role, "admin");
});

test("compte admin initial absent : on démarre hors production (journal), refus de démarrer en production", async () => {
  const { openDb } = await import("../src/commun/db.js");
  const { creerComptes } = await import("../src/comptes/comptes.js");
  const c = creerComptes(openDb(":memory:"));
  const lignes = [];
  const journal = { warn: (m) => lignes.push(m), log: (m) => lignes.push(m) };
  const save = { q: process.env.SURF_QUIET, e: process.env.NODE_ENV };
  try {
    delete process.env.SURF_QUIET;
    assert.equal(c.assurerAdminInitial({ motDePasse: "", journal }), "absent");
    assert.match(lignes[0], /SURF_ADMIN_PASSWORD absent/);
    assert.equal(c.assurerAdminInitial({ motDePasse: "court", journal }), "absent");
    process.env.NODE_ENV = "production";
    assert.throws(() => c.assurerAdminInitial({ motDePasse: "", journal }), /SURF_ADMIN_PASSWORD absent/);
  } finally {
    process.env.SURF_QUIET = save.q;
    save.e === undefined ? delete process.env.NODE_ENV : (process.env.NODE_ENV = save.e);
  }
  assert.equal(c.nombreAdmins(), 0);
});

// ───────────────────────── Migration ─────────────────────────

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "surf-comptes-")), "fiches.db");

test("migration : base au schéma du lot 1 avec fiches (dont démo) → tables de comptes créées, lignes gardées, idempotente", async () => {
  const { openDb } = await import("../src/commun/db.js");
  const { chargerSessionsDemo } = await import("../src/fiches/fiches.js");
  const { creerComptes } = await import("../src/comptes/comptes.js");
  const fichier = tmp();
  const ancien = new DatabaseSync(fichier);
  ancien.exec(fs.readFileSync(path.join(ici, "fixtures", "schema-lot1.sql"), "utf8"));
  ancien.exec("INSERT INTO spots (id, nom, ville, lat, lon) VALUES ('hendaye-plage', 'Hendaye Plage', 'Hendaye', 43.37, -1.77)");
  ancien.exec(`INSERT INTO sessions (id, appareil_id, spot_id, date, duree_min, source, statut) VALUES ('w1', 'appareil_lot1_0123456789', 'hendaye-plage', '2026-11-01', 60, 'web', 'verifiee')`);
  ancien.exec("INSERT INTO symptomes (session_id, consentement_le, gastro) VALUES ('w1', '2026-11-01 11:00:00', 1)");
  assert.ok(!ancien.prepare("SELECT 1 FROM sqlite_master WHERE name = 'comptes'").get());
  ancien.close();
  for (let tour = 0; tour < 2; tour++) {
    const base = openDb(fichier);
    const demo = chargerSessionsDemo(base, path.join(ici, "fixtures", "sessions-demo.json"));
    assert.equal(tour === 0 ? demo.inserees : demo.deja_la, 10, "les 10 fiches de démo");
    assert.equal(base.db.prepare("SELECT COUNT(*) AS n FROM sessions").get().n, 11);
    for (const t of ["comptes", "sessions_connexion"]) assert.ok(base.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t), t);
    assert.ok(base.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'sessions_compte'").get());
    assert.equal(base.db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE compte_id IS NOT NULL").get().n, 0);
    assert.equal(base.db.prepare("SELECT gastro FROM symptomes WHERE session_id = 'w1'").get().gastro, 1);
    if (tour === 0) {
      // Pas de clé étrangère sur la colonne du lot 1 : la cohérence est assurée par le code.
      const c = creerComptes(base);
      const compte = c.creer({ pseudo: "migre", hash: "00", sel: "00" });
      assert.equal(c.rattacher(compte.id, "appareil_lot1_0123456789"), 1);
      c.supprimerCompte(compte.id, "anonymiser");
      const w1 = base.db.prepare("SELECT compte_id, appareil_id FROM sessions WHERE id = 'w1'").get();
      assert.deepEqual({ ...w1 }, { compte_id: null, appareil_id: null });
      assert.equal(base.db.prepare("SELECT COUNT(*) AS n FROM symptomes WHERE session_id = 'w1'").get().n, 0);
      base.db.exec("INSERT INTO symptomes (session_id, consentement_le, gastro) VALUES ('w1', '2026-11-01 11:00:00', 1)");
    }
    base.close();
  }
});

test("migration : base d'avant le lot 1 (prod) → compte_id ajoutée AVEC clé étrangère vers comptes (ON DELETE SET NULL)", async () => {
  const { openDb } = await import("../src/commun/db.js");
  const fichier = tmp();
  const ancien = new DatabaseSync(fichier);
  ancien.exec(fs.readFileSync(path.join(ici, "fixtures", "schema-lot1.sql"), "utf8").replace(/^\s*compte_id\s.*\n/m, ""));
  ancien.exec("INSERT INTO spots (id, nom, ville, lat, lon) VALUES ('hendaye-plage', 'Hendaye Plage', 'Hendaye', 43.37, -1.77)");
  ancien.exec(`INSERT INTO sessions (id, spot_id, date, source, statut) VALUES ('d1', 'hendaye-plage', '2026-11-01', 'demo', 'verifiee')`);
  ancien.close();
  for (let tour = 0; tour < 2; tour++) {
    const base = openDb(fichier);
    const fk = base.db.prepare("PRAGMA foreign_key_list(sessions)").all().find((f) => f.from === "compte_id");
    assert.equal(fk?.table, "comptes");
    assert.equal(fk.on_delete, "SET NULL");
    assert.equal(base.db.prepare("SELECT compte_id FROM sessions WHERE id = 'd1'").get().compte_id, null);
    assert.equal(base.db.prepare("PRAGMA foreign_key_check").all().length, 0);
    base.close();
  }
});
