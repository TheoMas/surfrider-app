// Phase 1.1 : base des fiches (/api/fiches), sécurité du site public et accueil curl.
// Reprend les points de la checklist du plan technique (jetons, mode public, champs jamais exposés…).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

let server, base, guardMod, termMod, dbMod;
const ADMIN = "jeton-admin-de-test";
const INTERNE = "jeton-interne-de-test";
const APPAREIL = "appareil_de_test_0123456789";

before(async () => {
  Object.assign(process.env, {
    DOCAGENT_QUIET: "1",
    DOCAGENT_OFFLINE: "1",
    DOCAGENT_DB: ":memory:",
    DOCAGENT_PUBLIC: "1",
    DOCAGENT_ADMIN_TOKEN: ADMIN,
    DOCAGENT_INTERNAL_TOKEN: INTERNE,
    DOCAGENT_RATE_FICHES: "4/1m",
    DOCAGENT_RATE_LIGHT: "6/1m",
    DOCAGENT_TRUST_PROXY: "1",
  });
  const mod = await import("../src/server.js");
  dbMod = mod.db;
  guardMod = await import("../src/guard.js");
  termMod = await import("../src/terminal.js");
  await new Promise((ok) => (server = mod.app.listen(0, "127.0.0.1", ok)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); server.closeAllConnections(); });

// Chaque requête vient d'une IP différente (sauf si on en impose une) : les limites ne se mélangent pas.
let n = 0;
const ip = () => `198.18.${Math.floor(++n / 250)}.${n % 250}`;
const req = (path, { method = "GET", body, headers = {}, from = ip() } = {}) =>
  fetch(base + path, {
    method,
    headers: { "X-Forwarded-For": from, ...(body !== undefined && { "Content-Type": "application/json" }), ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });

const fiche = (extra = {}) => ({
  spot_id: "anglet-les-cavaliers", date: "2026-12-03", heure_debut: "09:00", heure_fin: "11:30",
  discipline: "surf", frequentation: { pratiquants: 20 }, produits: ["creme_solaire"],
  pollution: { dechets: true, eau_trouble: true }, pseudo: "Léa", appareil_id: APPAREIL, ...extra,
});

// ───────────────────────── /api/fiches ─────────────────────────

test("les spots sont chargés au démarrage et triés par distance si on donne une position", async () => {
  const tous = await (await req("/api/fiches/spots")).json();
  assert.ok(tous.length >= 20);
  const proches = await (await req("/api/fiches/spots?lat=43.516&lon=-1.529")).json(); // aux Cavaliers
  assert.equal(proches[0].id, "anglet-les-cavaliers");
  assert.ok(proches[0].distance_km < 1);
  assert.ok(proches[1].distance_km >= proches[0].distance_km);
});

test("créer une fiche : 201, durée calculée depuis les heures, statut vérifié, rien de secret dans la réponse", async () => {
  const r = await req("/api/fiches/sessions", { method: "POST", body: fiche({ client_uuid: crypto.randomUUID() }) });
  assert.equal(r.status, 201);
  const s = await r.json();
  assert.equal(s.duree_min, 150);
  assert.equal(s.statut, "verifiee");
  assert.equal(s.source, "web");
  assert.equal(s.spot_nom, "Les Cavaliers");
  assert.ok(!("appareil_id" in s) && !("client_uuid" in s));
});

test("rejouer l'envoi avec le même client_uuid ne crée pas de doublon (file hors ligne)", async () => {
  const client_uuid = crypto.randomUUID();
  const a = await req("/api/fiches/sessions", { method: "POST", body: fiche({ client_uuid, source: "pwa" }) });
  const b = await req("/api/fiches/sessions", { method: "POST", body: fiche({ client_uuid, source: "pwa" }) });
  assert.equal(a.status, 201);
  assert.equal(b.status, 200);
  assert.equal((await a.json()).id, (await b.json()).id);
});

test("validation stricte : champ inconnu (dont santé), spot inconnu, date future, fin avant début", async () => {
  const post = async (body) => (await req("/api/fiches/sessions", { method: "POST", body })).status;
  assert.equal(await post(fiche({ symptomes: ["otite"] })), 400); // aucun champ de santé par cette voie
  assert.equal(await post(fiche({ admin: true })), 400);
  assert.equal(await post(fiche({ date: "2099-01-01" })), 400);
  assert.equal(await post(fiche({ heure_debut: "11:00", heure_fin: "10:00" })), 400);
  assert.equal(await post(fiche({ duree_min: 9999, heure_debut: null, heure_fin: null })), 400);
  const r = await req("/api/fiches/sessions", { method: "POST", body: fiche({ spot_id: "plage-imaginaire" }) });
  assert.equal(r.status, 400);
  assert.ok((await r.json()).spots.includes("anglet-les-cavaliers")); // on renvoie la liste des spots connus
});

test("aucune réponse publique ne contient appareil_id ni client_uuid", async () => {
  const client_uuid = crypto.randomUUID();
  const s = await (await req("/api/fiches/sessions", { method: "POST", body: fiche({ client_uuid }) })).json();
  for (const path of ["/api/fiches/sessions", `/api/fiches/sessions/${s.id}`, "/api/fiches/spots/anglet-les-cavaliers", "/api/fiches/stats"]) {
    const txt = await (await req(path)).text();
    assert.ok(!txt.includes(APPAREIL) && !txt.includes(client_uuid) && !txt.includes("appareil_id") && !txt.includes("client_uuid"), path);
  }
  // même « mes sessions » ne renvoie pas l'identifiant
  const mes = await (await req(`/api/fiches/sessions?appareil=${APPAREIL}`, { headers: { "X-Appareil": APPAREIL } })).text();
  assert.ok(!mes.includes("appareil_id") && !mes.includes(client_uuid));
});

test("« mes sessions » exige l'en-tête X-Appareil identique à l'identifiant demandé", async () => {
  assert.equal((await req(`/api/fiches/sessions?appareil=${APPAREIL}`)).status, 403);
  assert.equal((await req(`/api/fiches/sessions?appareil=${APPAREIL}`, { headers: { "X-Appareil": "autre_appareil_0123456789" } })).status, 403);
  const r = await req(`/api/fiches/sessions?appareil=${APPAREIL}`, { headers: { "X-Appareil": APPAREIL } });
  assert.equal(r.status, 200);
  assert.ok((await r.json()).length >= 1);
});

test("symptômes : créateur + consentement obligatoires, jamais publics, seulement dans l'export admin", async () => {
  const s = await (await req("/api/fiches/sessions", { method: "POST", body: fiche() })).json();
  const url = `/api/fiches/sessions/${s.id}/symptomes`;
  assert.equal((await req(url, { method: "POST", body: { consentement: true, otite: true }, headers: { "X-Appareil": "intrus_0123456789abcdef" } })).status, 403);
  assert.equal((await req(url, { method: "POST", body: { otite: true }, headers: { "X-Appareil": APPAREIL } })).status, 400);
  assert.equal((await req(url, { method: "POST", body: { consentement: true, otite: true }, headers: { "X-Appareil": APPAREIL } })).status, 204);
  const pub = await (await req(`/api/fiches/sessions/${s.id}`)).text();
  assert.doesNotMatch(pub, /otite/);
  const csv = await (await req("/api/fiches/export.csv", { headers: { "X-DocAgent-Admin": ADMIN } })).text();
  const ligne = csv.split("\n").find((l) => l.startsWith(s.id));
  assert.ok(ligne, "la fiche est dans l'export");
  assert.match(csv.split("\n")[0], /otite/);
});

test("l'export CSV exclut les fiches non vérifiées par défaut, et neutralise les formules", async () => {
  const { session } = dbMod.createSession({ spot_id: "hendaye-plage", date: "2026-12-01", commentaire: "=HYPERLINK(\"x\")" }, { source: "curl", statut: "non_verifiee" });
  const h = { "X-DocAgent-Admin": ADMIN };
  assert.ok(!(await (await req("/api/fiches/export.csv", { headers: h })).text()).includes(session.id));
  const tout = await (await req("/api/fiches/export.csv?inclure=non_verifiees", { headers: h })).text();
  assert.ok(tout.includes(session.id));
  assert.ok(tout.includes("'=HYPERLINK"), "une cellule qui commence par = est neutralisée");
});

test("statistiques : agrégats seulement, sans donnée individuelle", async () => {
  const st = await (await req("/api/fiches/stats")).json();
  assert.ok(st.sessions >= 1 && st.heures_dans_l_eau > 0);
  assert.ok(st.par_spot.some((p) => p.id === "anglet-les-cavaliers" && p.dechets >= 1));
  assert.doesNotMatch(JSON.stringify(st), /otite|pseudo|Léa/);
});

// ───────────────────────── Sécurité (checklist du plan) ─────────────────────────

test("sans jeton, l'export CSV et /api/ia/reset sont refusés (mode public actif)", async () => {
  assert.equal((await req("/api/fiches/export.csv")).status, 403);
  assert.equal((await req("/api/fiches/export.csv", { headers: { "X-DocAgent-Admin": "faux" } })).status, 403);
  assert.equal((await req("/api/ia/reset", { method: "POST", body: {} })).status, 403);
});

test("jetonValide : un jeton attendu vide ne valide jamais rien", () => {
  const { jetonValide } = guardMod;
  assert.equal(jetonValide("", ""), false);
  assert.equal(jetonValide(undefined, undefined), false);
  assert.equal(jetonValide("", "x"), false);
  assert.equal(jetonValide("abc", ""), false);
  assert.equal(jetonValide("abc", "abd"), false);
  assert.equal(jetonValide("abc", "abc"), true);
});

test("le mode public est forcé par NODE_ENV=production, même sans DOCAGENT_PUBLIC", () => {
  const save = { p: process.env.DOCAGENT_PUBLIC, e: process.env.NODE_ENV };
  delete process.env.DOCAGENT_PUBLIC;
  process.env.NODE_ENV = "development";
  assert.equal(guardMod.isPublic(), false);
  process.env.NODE_ENV = "production";
  assert.equal(guardMod.isPublic(), true);
  process.env.DOCAGENT_PUBLIC = save.p;
  save.e === undefined ? delete process.env.NODE_ENV : (process.env.NODE_ENV = save.e);
});

test("trust proxy : « 1 » devient un nombre de sauts (sinon Express ne fait confiance à personne)", () => {
  assert.equal(guardMod.trustProxy("1"), 1);
  assert.equal(guardMod.trustProxy("true"), true);
  assert.equal(guardMod.trustProxy("loopback"), "loopback");
});

test("la limite générale s'applique par IP réelle ; le jeton interne n'exempte que les lectures", async () => {
  const from = "203.0.113.77";
  let last;
  for (let i = 0; i < 7; i++) last = await req("/api/fiches/stats", { from });
  assert.equal(last.status, 429, "7e requête au-delà de 6/min");
  // lectures signées par Next : exemptées
  for (let i = 0; i < 3; i++) assert.equal((await req("/api/fiches/stats", { from, headers: { "X-Surf-Interne": INTERNE } })).status, 200);
  // en-tête vide ou faux : aucune exemption
  assert.equal((await req("/api/fiches/stats", { from, headers: { "X-Surf-Interne": "" } })).status, 429);
  assert.equal((await req("/api/fiches/stats", { from, headers: { "X-Surf-Interne": "faux" } })).status, 429);
});

test("un POST signé avec le jeton interne reste limité (DOCAGENT_RATE_FICHES)", async () => {
  const from = "203.0.113.88";
  const h = { "X-Surf-Interne": INTERNE };
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await req("/api/fiches/sessions", { method: "POST", body: fiche(), from, headers: h })).status);
  assert.deepEqual(codes.slice(0, 4), [201, 201, 201, 201]);
  assert.equal(codes[4], 429);
});

test("CORS : rien en production, localhost:3000 seulement en développement", async () => {
  const r = await req("/api/fiches/spots", { headers: { Origin: "http://localhost:3000" } });
  assert.equal(r.headers.get("access-control-allow-origin"), null);
  const save = process.env.DOCAGENT_PUBLIC;
  delete process.env.DOCAGENT_PUBLIC;
  assert.equal(guardMod.corsOrigin("http://localhost:3000"), "http://localhost:3000");
  assert.equal(guardMod.corsOrigin("https://site-pirate.example"), null);
  process.env.DOCAGENT_PUBLIC = save;
});

// ───────────────────────── curl ─────────────────────────

/** GET brut, pour imposer Host et User-Agent comme le ferait curl derrière NPM. */
const brut = (path, headers) =>
  new Promise((ok, ko) => {
    const u = new URL(base + path);
    http.get({ host: u.hostname, port: u.port, path: u.pathname + u.search, headers: { "X-Forwarded-For": ip(), ...headers } }, (res) => {
      let b = "";
      res.setEncoding("utf8").on("data", (c) => (b += c)).on("end", () => ok({ status: res.statusCode, type: res.headers["content-type"], body: b }));
    }).on("error", ko);
  });

test("curl / renvoie l'accueil en texte (et non la page de démo HTML), en moins de 80 colonnes", async () => {
  const t0 = Date.now();
  const r = await brut("/", { "User-Agent": "curl/8.5.0", Host: "surf.un-nom-de-domaine-assez-long.example.org" });
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(r.status, 200);
  assert.match(r.type, /^text\/plain; charset=utf-8/);
  assert.doesNotMatch(r.body, /<html|<!doctype/i);
  assert.match(r.body, /copier-coller une commande/);
  for (const l of r.body.split("\n")) assert.ok(termMod.sansAnsi(l).length <= 80, `ligne trop longue : « ${termMod.sansAnsi(l)} »`);
  const plain = await brut("/?plain", { "User-Agent": "curl/8.5.0" });
  assert.doesNotMatch(plain.body, /\x1b\[/);
});

test("un navigateur sur / va vers /docagent/ (302) ; curl et wget sur /api reçoivent du JSON (healthcheck)", async () => {
  const racine = await new Promise((ok) => http.get(`${base}/`, { headers: { "User-Agent": "Mozilla/5.0", "X-Forwarded-For": ip() } }, (res) => { res.resume(); ok(res); }));
  assert.equal(racine.statusCode, 302);
  assert.equal(racine.headers.location, "/docagent/");
  const nav = await brut("/docagent/", { "User-Agent": "Mozilla/5.0", Accept: "text/html" });
  assert.match(nav.type, /text\/html/);
  for (const ua of ["curl/8.5.0", "Wget/1.21.4"]) {
    const r = await brut("/api/fiches/spots", { "User-Agent": ua });
    assert.equal(r.status, 200);
    assert.match(r.type, /application\/json/);
  }
});

test("un écran curl inconnu répond 404 avec l'aide, en texte", async () => {
  const r = await brut("/nimporte-quoi", { "User-Agent": "curl/8.5.0" });
  assert.equal(r.status, 404);
  assert.match(r.body, /Écran inconnu/);
});
