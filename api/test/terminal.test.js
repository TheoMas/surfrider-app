// Piste terminal (défi « curl-moi ça ») : chaque écran rendu, 80 colonnes, < 1 s, ?plain, en-têtes,
// POST /sessions par curl -d, limites, cache Open-Meteo (les écrans ne l'appellent jamais).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

let server, base, db, E, meteo, JETON;
const APPAREIL = "appareil_secret_terminal_0123456789";
const CLIENT_UUID = "3b241101-e2bb-4255-8caf-4136c566a962";
const SITE = "https://surfrider-app.nirox-server.com";

// Les écrans ne doivent JAMAIS appeler Open-Meteo : tout fetch du serveur pendant les tests est compté.
let appelsReseau = 0;
const vraiFetch = globalThis.fetch; // pour les envois multipart du test lui-même
globalThis.fetch = async () => { appelsReseau++; throw new Error("réseau interdit dans les écrans"); };

before(async () => {
  Object.assign(process.env, {
    SURF_QUIET: "1", SURF_OFFLINE: "1", SURF_DB: ":memory:", SURF_PUBLIC: "1",
    SURF_ADMIN_TOKEN: "a", SURF_INTERNAL_TOKEN: "b",
    SURF_RATE_FICHES: "5/1m", SURF_RATE_LIGHT: "200/1m", SURF_TRUST_PROXY: "1",
  });
  const mod = await import("../src/server.js");
  db = mod.db;
  E = await import("../src/terminal/ecrans.js");
  meteo = await import("../src/surf/meteo.js");
  // Compte d'équipe et son jeton personnel : curl -F …/verifier exige Authorization: Bearer <jeton>.
  const { hacherMotDePasseSync } = await import("../src/comptes/secrets.js");
  const equipe = mod.comptes.creer({ pseudo: "equipe-terminal", ...hacherMotDePasseSync("mot-de-passe-equipe"), role: "equipe" });
  JETON = mod.comptes.creerJetonPersonnel(equipe.id);
  // Une fiche du web, avec appareil et client_uuid (qui ne doivent jamais s'afficher) et un pseudo piégé.
  db.createSession({
    spot_id: "anglet-les-cavaliers", date: "2026-11-28", heure_debut: "09:00", heure_fin: "10:30", duree_min: 90,
    discipline: "surf", pseudo: "Léa\x1b[31m\x1b]0;pwn\x07", appareil_id: APPAREIL, client_uuid: CLIENT_UUID,
    frequentation: { pratiquants: 12, baigneurs: 3 }, produits: ["creme_solaire"], pollution: { dechets: true, eau_trouble: true },
    commentaire: "Beaucoup de plastique en haut de plage après la tempête, et une eau marron près de l'embouchure. ".repeat(3),
  }, { source: "web", statut: "verifiee" });
  await new Promise((ok) => (server = mod.app.listen(0, "127.0.0.1", ok)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); server.closeAllConnections(); });

let n = 0;
const ip = () => `198.51.${Math.floor(++n / 250)}.${n % 250}`;

/** Requête brute (comme curl) : en-têtes imposés, corps texte, durée mesurée. */
const curl = (path, { method = "GET", body, headers = {}, from = ip(), ua = "curl/8.5.0" } = {}) =>
  new Promise((ok, ko) => {
    const u = new URL(base + path);
    const t0 = Date.now();
    const req = http.request({
      host: u.hostname, port: u.port, path: u.pathname + u.search, method,
      headers: {
        "User-Agent": ua, "X-Forwarded-For": from,
        ...(body !== undefined && { "Content-Type": "application/x-www-form-urlencoded", "Content-Length": Buffer.byteLength(body) }),
        ...headers,
      },
    }, (res) => {
      let b = "";
      res.setEncoding("utf8").on("data", (c) => (b += c)).on("end", () =>
        ok({ status: res.statusCode, headers: res.headers, type: res.headers["content-type"], body: b, ms: Date.now() - t0 }));
    });
    req.on("error", ko);
    if (body !== undefined) req.write(body);
    req.end();
  });

/** Lignes de plus de 80 colonnes, ANSI retiré. Seule exception : une adresse web seule sur sa ligne. */
const tropLongues = (t) => t.split("\n").map((l) => E.sansAnsi(l))
  .filter((l) => E.largeur(l) > 80 && !/^https?:\/\/\S+$/.test(l));

function verifierEcran(r, { status = 200 } = {}) {
  assert.equal(r.status, status, r.body);
  assert.match(r.type, /^text\/plain; charset=utf-8/);
  assert.ok(r.ms < 1000, `réponse en ${r.ms} ms`);
  assert.deepEqual(tropLongues(r.body), []);
  assert.match(r.headers.vary, /User-Agent/);
  assert.equal(r.headers["cache-control"], "no-store");
  assert.doesNotMatch(r.body, /<html|<!doctype/i);
  // appareil_id et client_uuid ne s'affichent jamais ; aucune séquence de terminal venue d'un utilisateur.
  assert.ok(!r.body.includes(APPAREIL) && !r.body.includes(CLIENT_UUID));
  assert.doesNotMatch(r.body, /\x1b\]|\x07/);
}

const premiereSession = () => db.listSessions({ limit: 1 })[0];

// ───────────────────────── Écrans ─────────────────────────

test("curl -A curl/8 / renvoie du text/plain", async () => {
  const r = await curl("/", { ua: "curl/8" });
  verifierEcran(r);
  assert.match(r.body, /Surfrider App/);
  assert.match(r.body, /copiez-collez une commande/);
});

test("chaque écran est rendu : 80 colonnes, < 1 s, en-têtes, en couleurs puis en ?plain", async () => {
  const id = premiereSession().id;
  const ecrans = ["/", "/aide", "/spots", "/spots/anglet-les-cavaliers", "/spots/mimizan-plage", "/sessions",
    `/session/${id}`, `/session/${id.slice(0, 8)}`, `/sessions/${id}`, "/stats"];
  for (const p of ecrans) {
    const couleur = await curl(p);
    verifierEcran(couleur);
    assert.match(couleur.body, /\x1b\[/, `${p} devrait avoir des couleurs`);
    const plain = await curl(`${p}?plain`);
    verifierEcran(plain);
    assert.doesNotMatch(plain.body, /\x1b/, `${p}?plain ne doit contenir aucun code ANSI`);
    assert.equal(E.sansAnsi(couleur.body), plain.body, `${p} : même texte avec ou sans couleurs`);
  }
  // Un écran vide (aucune session sur Mimizan) reste propre.
  assert.match((await curl("/spots/mimizan-plage?plain")).body, /Aucune session/);
});

test("les écrans se lisent dans des cadres en caractères de boîte", async () => {
  const r = await curl("/spots?plain");
  assert.match(r.body, /╭─ Spots · 22 ─+╮/);
  assert.match(r.body, /╰─+╯/);
  for (const l of r.body.split("\n").filter((x) => x.includes("│"))) assert.equal(E.largeur(l), 80, l);
});

test("/spots : villes, sessions du mois, heure des conditions et attribution Open-Meteo", async () => {
  const r = await curl("/spots?plain");
  assert.match(r.body, /Saint-Jean-de-Luz/);
  assert.match(r.body, /anglet-les-cavaliers/);
  assert.match(r.body, /Données météo : Open-Meteo\.com/);
  assert.match(r.body, /Conditions pas encore reçues|Conditions de/);
});

test("/sessions : 10 au plus, badge « non vérifiée », pseudo nettoyé", async () => {
  for (let i = 0; i < 12; i++) db.createSession({ spot_id: "hendaye-plage", date: "2026-11-01", duree_min: 30 }, { source: "curl", statut: "non_verifiee" });
  const r = await curl("/sessions?plain");
  verifierEcran(r);
  const lignes = r.body.split("\n").filter((l) => /│ [0-9a-f]{8}  /.test(l));
  assert.equal(lignes.length, 10);
  assert.match(r.body, /● non vérifiée/);
});

test("/session/<id> : fiche complète sans symptômes, pseudo sans séquence de terminal", async () => {
  const s = db.listSessions({ limit: 50 }).find((x) => x.pseudo);
  db.declarerSymptomes(s.id, { otite: true, gastro: true, autre: "SYMPTOME-SECRET" });
  const r = await curl(`/session/${s.id.slice(0, 8)}?plain`);
  verifierEcran(r);
  assert.match(r.body, /Les Cavaliers · Anglet/);
  assert.match(r.body, /12 pratiquants/);
  assert.match(r.body, /Commentaire/);
  assert.match(r.body, /Léa/);
  assert.doesNotMatch(r.body, /otite|gastro|SYMPTOME-SECRET|sympt/i);
  assert.ok(r.body.includes(`${SITE}/sessions/${s.id}`));
  const introuvable = await curl("/session/00000000?plain");
  verifierEcran(introuvable, { status: 404 });
  assert.match(introuvable.body, /Fiche introuvable/);
});

test("/stats : barres ASCII des heures et de la pollution", async () => {
  const r = await curl("/stats?plain");
  verifierEcran(r);
  assert.match(r.body, /Heures dans l'eau par spot/);
  assert.match(r.body, /█/);
  assert.match(r.body, /déchets/);
});

test("toute route inconnue → l'aide avec un message clair (GET comme POST)", async () => {
  for (const [method, p] of [["GET", "/nimporte-quoi"], ["GET", "/spots/a/b"], ["DELETE", "/sessions"], ["POST", "/spots"]]) {
    const r = await curl(`${p}?plain`, { method });
    verifierEcran(r, { status: 404 });
    assert.match(r.body, /Écran inconnu/);
    assert.match(r.body, /\/spots/);
  }
  const spot = await curl("/spots/atlantide?plain");
  verifierEcran(spot, { status: 404 });
  assert.match(spot.body, /Spot inconnu : atlantide/);
  assert.match(spot.body, /hossegor-la-graviere/);
});

test("Vary: User-Agent et Cache-Control: no-store partout (API et page web aussi)", async () => {
  for (const [p, ua] of [["/api/fiches/spots", "curl/8.5.0"], ["/", "Mozilla/5.0"], ["/api/fiches/stats", "Mozilla/5.0"]]) {
    const r = await curl(p, { ua });
    assert.match(r.headers.vary, /User-Agent/, p);
    assert.equal(r.headers["cache-control"], "no-store", p);
  }
});

// ───────────────────────── POST /sessions ─────────────────────────

const poster = (body, opts = {}) => curl("/sessions?plain", { method: "POST", body, ...opts });

test("curl -d enregistre une fiche non vérifiée et renvoie la fiche et son adresse web", async () => {
  const r = await poster("spot=anglet-les-cavaliers&duree=90&eau=trouble&dechets=oui&pseudo=Max");
  verifierEcran(r, { status: 201 });
  assert.match(r.body, /Session enregistrée/);
  const id = /Identifiant\s+([0-9a-f-]{36})/.exec(r.body)[1];
  assert.ok(r.body.includes(`${SITE}/sessions/${id}`));
  const s = db.getSession(id);
  assert.equal(s.statut, "non_verifiee");
  assert.equal(s.source, "curl");
  assert.equal(s.duree_min, 90);
  assert.deepEqual(s.pollution, { eau_trouble: true, dechets: true });
  assert.equal(s.date, new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }));
  // Pas d'appareil : la fiche ne peut porter ni « mes sessions » ni symptômes.
  assert.equal(db.db.prepare("SELECT appareil_id FROM sessions WHERE id = ?").get(id).appareil_id, null);
  // Les fiches curl restent hors de l'export Surfrider par défaut.
  assert.ok(!db.exportRows().some((x) => x.id === id));
});

test("curl -d : spot inconnu → liste des spots ; durée hors 1–600 ; champs inconnus refusés avec un exemple", async () => {
  const spot = await poster("spot=atlantide&duree=60");
  verifierEcran(spot, { status: 400 });
  assert.match(spot.body, /Spot inconnu/);
  assert.match(spot.body, /anglet-les-cavaliers/);

  for (const d of ["duree=0", "duree=601", "duree=abc", "duree=-5", ""]) {
    const r = await poster(`spot=hendaye-plage${d ? `&${d}` : ""}`);
    verifierEcran(r, { status: 400 });
    assert.match(r.body, /duree/);
  }
  const borne = await poster("spot=hendaye-plage&duree=600");
  assert.equal(borne.status, 201);

  const inconnu = await poster("spot=hendaye-plage&duree=60&couleur=bleu");
  verifierEcran(inconnu, { status: 400 });
  assert.match(inconnu.body, /champ inconnu : « couleur »/);
  assert.match(inconnu.body, /curl .*\/sessions/);
  assert.match(inconnu.body, /-d "spot=anglet-les-cavaliers&duree=90/);

  const double = await poster("spot=hendaye-plage&duree=60&duree=90");
  assert.equal(double.status, 400);
  assert.match(double.body, /champ répété/);

  const valeur = await poster("spot=hendaye-plage&duree=60&eau=verte");
  assert.equal(valeur.status, 400);
  assert.match(valeur.body, /claire ou trouble/);

  const vide = await poster("");
  assert.equal(vide.status, 400);
});

test("curl -d : aucun champ de santé accepté, et rien n'est enregistré", async () => {
  const avant = db.stats().sessions;
  for (const champ of ["otite=oui", "symptomes=gastro", "consentement=true", "sante=mal"]) {
    const r = await poster(`spot=hendaye-plage&duree=60&${champ}`);
    verifierEcran(r, { status: 400 });
    assert.match(r.body, /symptômes/i);
  }
  assert.equal(db.stats().sessions, avant);
  assert.equal(db.db.prepare("SELECT COUNT(*) AS n FROM symptomes WHERE autre IS NULL OR autre != 'SYMPTOME-SECRET'").get().n, 0);
});

test("curl -d : limite SURF_RATE_FICHES sur l'IP réelle, partagée avec /api/fiches", async () => {
  const from = "203.0.113.77";
  for (let i = 0; i < 4; i++) assert.equal((await poster("spot=ondres-plage&duree=20", { from })).status, 201);
  // La 5e écriture passe par l'API JSON : même compteur.
  const api = await new Promise((ok) => {
    const body = JSON.stringify({ spot_id: "ondres-plage", date: "2026-12-01", duree_min: 20 });
    const u = new URL(`${base}/api/fiches/sessions`);
    const q = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": from, "Content-Length": Buffer.byteLength(body) } }, (res) => { res.resume(); ok(res.statusCode); });
    q.end(body);
  });
  assert.equal(api, 201);
  const bloque = await poster("spot=ondres-plage&duree=20", { from });
  verifierEcran(bloque, { status: 429 });
  assert.match(bloque.body, /Trop de demandes/);
  // Une autre IP (X-Forwarded-For, trust proxy 1) n'est pas touchée.
  assert.equal((await poster("spot=ondres-plage&duree=20", { from: "203.0.113.78" })).status, 201);
});

test("un corps JSON illisible envoyé par curl reçoit une erreur en texte", async () => {
  const r = await curl("/sessions", { method: "POST", body: "{pas du json", headers: { "Content-Type": "application/json" } });
  assert.equal(r.status, 400);
  assert.match(r.type, /^text\/plain/);
});

// ───────────────────────── /vague ─────────────────────────

test("/vague : animation en flux, moins de 3 s, 80 colonnes ; ?plain donne une image fixe", async () => {
  const r = await curl("/vague");
  assert.equal(r.status, 200);
  assert.ok(r.ms < 3000, `vague en ${r.ms} ms`);
  assert.equal(r.headers["x-accel-buffering"], "no");
  assert.ok((r.body.match(/\x1b\[7A/g) ?? []).length >= 10, "plusieurs images");
  assert.deepEqual(tropLongues(r.body.replace(/\x1b\[\d+A/g, "")), []);
  const plain = await curl("/vague?plain");
  verifierEcran(plain);
  assert.doesNotMatch(plain.body, /\x1b/);
  assert.match(plain.body, /≈/);
});

// ───────────────────────── Cache Open-Meteo ─────────────────────────

/** Fausse API Open-Meteo : une réponse par spot, dans l'ordre des coordonnées demandées. */
function fauxOpenMeteo({ marineEnPanne = false, meteoEnPanne = false, vague = 1.8 } = {}) {
  const urls = [];
  const fetchFn = async (url) => {
    urls.push(url);
    const u = new URL(url);
    const nb = u.searchParams.get("latitude").split(",").length;
    const marine = u.hostname.startsWith("marine");
    if ((marine && marineEnPanne) || (!marine && meteoEnPanne)) return { ok: false, status: 503, json: async () => ({}) };
    const un = marine
      ? {
        current: { time: "2026-12-03T14:30", wave_height: vague, wave_period: 12.4, wave_direction: 295, swell_wave_height: 1.6,
          swell_wave_period: 13, swell_wave_direction: 290, sea_surface_temperature: 14.2, sea_level_height_msl: 0.3 },
        hourly: {
          time: Array.from({ length: 24 }, (_, h) => `2026-12-03T${String(h).padStart(2, "0")}:00`),
          sea_level_height_msl: Array.from({ length: 24 }, (_, h) => Math.cos(((h - 3) / 12.4) * 2 * Math.PI)),
        },
      }
      : { current: { time: "2026-12-03T14:30", wind_speed_10m: 18.4, wind_direction_10m: 90, wind_gusts_10m: 31, temperature_2m: 11.5, weather_code: 3 } };
    return { ok: true, status: 200, json: async () => Array.from({ length: nb }, () => structuredClone(un)) };
  };
  return { fetchFn, urls };
}

test("Open-Meteo : un appel groupé par API pour tous les spots, puis les écrans lisent le cache", async () => {
  const { fetchFn, urls } = fauxOpenMeteo();
  const maintenant = new Date();
  assert.equal(await meteo.rafraichirConditions(db, { fetchFn, maintenant }), 22);
  assert.equal(urls.length, 2);
  assert.equal(new URL(urls[0]).searchParams.get("latitude").split(",").length, 22);
  assert.ok(urls.some((u) => u.startsWith("https://marine-api.open-meteo.com/v1/marine?")));
  assert.ok(urls.some((u) => u.startsWith("https://api.open-meteo.com/v1/forecast?")));

  const avant = appelsReseau;
  const liste = await curl("/spots?plain");
  verifierEcran(liste);
  assert.match(liste.body, /1,8 m · 12 s/);
  assert.match(liste.body, /Conditions de \d\d h \d\d/);
  assert.match(liste.body, /Données météo : Open-Meteo\.com/);
  const spot = await curl("/spots/biarritz-cote-des-basques?plain");
  verifierEcran(spot);
  assert.match(spot.body, /Houle\s+1,8 m · 12 s · du ONO \(295°\)/);
  assert.match(spot.body, /Vent\s+18 km\/h, rafales 31 · du E/);
  assert.match(spot.body, /eau 14,2 °C · air 11,5 °C · nuageux/);
  assert.match(spot.body, /pleine mer 15 h 00/);
  assert.match(spot.body, /Données météo : Open-Meteo\.com/);
  assert.equal(appelsReseau, avant, "les écrans n'appellent jamais Open-Meteo");
});

test("Open-Meteo en panne : le cache garde les dernières conditions (et leur heure)", async () => {
  const lire = () => db.getSpot("hendaye-plage").conditions;
  await meteo.rafraichirConditions(db, { fetchFn: fauxOpenMeteo({ vague: 2.2 }).fetchFn, maintenant: new Date("2026-12-03T13:30:00Z") });
  const erreurs = console.error;
  console.error = () => {};
  try {
    // Les deux API en panne : rien ne bouge.
    assert.equal(await meteo.rafraichirConditions(db, { fetchFn: fauxOpenMeteo({ marineEnPanne: true, meteoEnPanne: true }).fetchFn }), 0);
    assert.equal(lire().houle.hauteur_m, 2.2);
    assert.equal(lire().recu_le, "2026-12-03T13:30:00.000Z");
    assert.equal(lire().marine_recu_le, "2026-12-03T13:30:00.000Z");
    assert.equal(lire().meteo_recu_le, "2026-12-03T13:30:00.000Z");
    // Seule la Marine API en panne : le vent est mis à jour, la houle d'avant reste, avec SON heure.
    await meteo.rafraichirConditions(db, { fetchFn: fauxOpenMeteo({ marineEnPanne: true }).fetchFn, maintenant: new Date("2026-12-03T17:30:00Z") });
    assert.equal(lire().houle.hauteur_m, 2.2);
    assert.equal(lire().vent.vitesse_kmh, 18);
    assert.equal(lire().marine_recu_le, "2026-12-03T13:30:00.000Z", "la houle garde son heure");
    assert.equal(lire().meteo_recu_le, "2026-12-03T17:30:00.000Z");
    assert.equal(lire().recu_le, "2026-12-03T13:30:00.000Z", "recu_le = la plus ancienne des deux");
    // getSpot est le sérialiseur de GET /api/fiches/spots/:id : les deux heures y sont exposées.
    assert.ok(db.listSpots().find((x) => x.id === "hendaye-plage").conditions.meteo_recu_le, "exposé aussi dans la liste");
    // Une exception réseau ne fait rien tomber.
    assert.equal(await meteo.rafraichirConditions(db, { fetchFn: async () => { throw new Error("ECONNRESET"); } }), 0);
  } finally { console.error = erreurs; }
  const r = await curl("/spots/hendaye-plage?plain");
  verifierEcran(r);
  assert.match(r.body, /Houle de (03\/12 à )?14 h 30, vent de (03\/12 à )?18 h 30/, "deux heures distinctes");
  assert.match(r.body, /dernières connues/, "la plus ancienne fait foi");
});

test("marées : prochaine pleine et basse mer lues sur la hauteur d'eau horaire", () => {
  const time = Array.from({ length: 24 }, (_, h) => `2026-12-03T${String(h).padStart(2, "0")}:00`);
  const sea_level_height_msl = time.map((_, h) => Math.cos(((h - 3) / 12.4) * 2 * Math.PI));
  assert.deepEqual(meteo.marees({ time, sea_level_height_msl }, "2026-12-03T05:00"), { pleine_mer: "15:00", basse_mer: "09:00" });
  assert.deepEqual(meteo.marees(undefined, "2026-12-03T05:00"), { pleine_mer: null, basse_mer: null });
});

// ───────────────────────── Rendu ─────────────────────────

test("verdict : une note moyenne (4,5/10) s'affiche entière, à la française", () => {
  const ctx = E.contexte({ plain: true, site: SITE });
  const report = { results: { fiabilite: { score_global: 41, incertitude_points: 6, verdict: "à vérifier", avis_independants: 2,
    criteres: [{ nom: "Chiffres précis et contextualisés", score: 4.5, ecart: 3 }, { nom: "Sources citées et vérifiables", score: 0 }] } }, runs: {} };
  const t = E.ecranVerdict(ctx, report);
  assert.match(t, /4,5\/10 ≠/);
  assert.match(t, / 0\/10/);
  assert.deepEqual(tropLongues(t), []);
});

test("rendu : largeur des caractères larges, coupe, nettoyage, cardinaux, durées", () => {
  assert.equal(E.largeur("été"), 3);
  assert.equal(E.largeur("海浪"), 4);
  assert.equal(E.largeur("\x1b[31mrouge\x1b[0m"), 5);
  assert.equal(E.coupe("Vieux-Boucau-les-Bains", 10), "Vieux-Bou…");
  assert.equal(E.coupe("海浪海浪海浪", 5), "海浪…");
  assert.equal(E.coupe("7", 3, { droite: true }), "  7");
  assert.equal(E.nettoyer("a\x1b[2Jb\r\nc\u202ed\x1b]0;titre\x07e"), "ab c de");
  assert.equal(E.cardinal(0), "N");
  assert.equal(E.cardinal(295), "ONO");
  assert.equal(E.cardinal(359), "N");
  assert.equal(E.duree(45), "45 min");
  assert.equal(E.duree(90), "1 h 30");
  assert.equal(E.barre(0, 10, 40), "");
  assert.equal(E.barre(10, 10, 4), "████");
});

// ───────────────────────── Vérification de documents ─────────────────────────

/** PDF minimal valide (une page, Helvetica), texte ASCII. */
function pdfMinimal(texte) {
  const flux = `BT /F1 12 Tf 72 720 Td (${texte}) Tj ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${flux.length} >>\nstream\n${flux}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/** DOCX minimal (jszip vient avec mammoth). */
async function docxMinimal(texte) {
  const JSZip = (await import("jszip")).default;
  const z = new JSZip();
  z.file("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  z.file("_rels/.rels", '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${texte}</w:t></w:r></w:p></w:body></w:document>`);
  return z.generateAsync({ type: "nodebuffer" });
}

const TEXTE = "Le budget est fixé à 1200 euros. Plus loin, le budget de 1500 euros doit encore être validé. Une étude prouve que 100% des plages seront propres.";

/** Envoi multipart (comme curl -F fichier=@…). */
async function envoyerFichier(chemin, nom, contenu, { ua = "curl/8.5.0", champ = "fichier", from = ip(), jeton = JETON } = {}) {
  const fd = new FormData();
  fd.append(champ, new Blob([contenu]), nom);
  const t0 = Date.now();
  const auth = jeton ? { Authorization: `Bearer ${jeton}` } : {}; // réservé à l'équipe : jeton personnel
  const r = await vraiFetch(base + chemin, { method: "POST", body: fd, headers: { "User-Agent": ua, "X-Forwarded-For": from, ...auth } });
  return { status: r.status, type: r.headers.get("content-type"), headers: r.headers, body: await r.text(), ms: Date.now() - t0 };
}

test("curl -F : .txt, .md, .pdf et .docx vérifiés, verdict en texte sur 80 colonnes", async () => {
  const docs = [["rapport.txt", Buffer.from(TEXTE)], ["notes.md", Buffer.from(`# Notes\n\n${TEXTE}`)],
    ["rapport.pdf", pdfMinimal(TEXTE.replace(/é/g, "e"))], ["rapport.docx", await docxMinimal(TEXTE)]];
  for (const [nom, contenu] of docs) {
    const r = await envoyerFichier("/verifier?plain", nom, contenu);
    assert.equal(r.status, 200, `${nom} : ${r.body}`);
    assert.match(r.type, /^text\/plain/);
    assert.deepEqual(tropLongues(r.body), [], nom);
    assert.match(r.body, new RegExp(`Vérification de ${nom.replace(".", "\\.")}`));
    assert.match(r.body, /Analyste/);
    assert.match(r.body, /╭─ Fiabilité/);
    assert.match(r.body, /╭─ Cohérence/);
    assert.match(r.body, /\d+\/100/);
    assert.doesNotMatch(r.body, /\x1b/);
    assert.equal(r.headers.get("x-accel-buffering"), "no");
  }
});

test("curl -F : type vérifié par extension ET signature, taille, champ, et GET /verifier = mode d'emploi", async () => {
  const exe = await envoyerFichier("/verifier?plain", "virus.exe", Buffer.from("MZ..."));
  assert.equal(exe.status, 415);
  assert.match(exe.body, /Format non pris en charge/);
  const faux = await envoyerFichier("/verifier?plain", "faux.pdf", Buffer.from("pas un pdf"));
  assert.equal(faux.status, 415);
  assert.match(faux.body, /ne correspond pas/);
  const binaire = await envoyerFichier("/verifier?plain", "binaire.txt", Buffer.from([0x41, 0x00, 0x42]));
  assert.equal(binaire.status, 415);
  const fauxDocx = await envoyerFichier("/verifier?plain", "faux.docx", Buffer.from("PK\x03\x04rien"));
  assert.equal(fauxDocx.status, 415);
  const gros = await envoyerFichier("/verifier?plain", "gros.txt", Buffer.alloc(10 * 1024 * 1024 + 10, 0x61));
  assert.equal(gros.status, 413);
  assert.match(gros.body, /10 Mo/);
  const champ = await envoyerFichier("/verifier?plain", "a.txt", Buffer.from(TEXTE), { champ: "file" });
  assert.equal(champ.status, 400);
  assert.match(champ.body, /fichier/);
  const vide = await envoyerFichier("/verifier?plain", "vide.txt", Buffer.alloc(0));
  assert.equal(vide.status, 400);
  const usage = await curl("/verifier?plain");
  verifierEcran(usage);
  assert.ok(usage.body.includes('curl -H "Authorization: Bearer <jeton>" \\') && usage.body.includes("-F fichier=@rapport.pdf \\"));
});

test("curl -F : limite d'analyses par IP (DOCAGENT_RATE_ANALYZE), refus en texte", async () => {
  const from = "203.0.113.90";
  let r;
  for (let i = 0; i < 12; i++) {
    r = await envoyerFichier("/verifier?plain", "a.txt", Buffer.from(TEXTE), { from });
    if (r.status === 429) break;
  }
  assert.equal(r.status, 429);
  assert.match(r.type, /^text\/plain/);
  assert.match(r.body, /Trop de demandes/);
});

test("web : /api/ia/verifier extrait le texte et renvoie le même flux que /analyze", async () => {
  const r = await envoyerFichier("/api/ia/verifier", "rapport.docx", await docxMinimal(TEXTE), { ua: "Mozilla/5.0" });
  assert.equal(r.status, 200);
  assert.match(r.type, /text\/event-stream/);
  const evts = r.body.split("\n\n").filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, "")));
  assert.equal(evts[0].type, "document");
  assert.equal(evts[0].nom, "rapport.docx");
  assert.ok(evts[0].texte.includes("1200 euros"));
  assert.ok(evts.some((e) => e.type === "agent_done" && e.agent === "fiabilite"));
  assert.equal(evts.at(-1).type, "done");
  const json = await envoyerFichier("/api/ia/verifier?format=json", "a.md", Buffer.from(TEXTE), { ua: "Mozilla/5.0" });
  assert.equal(JSON.parse(json.body).document.format, "texte");
  const refus = await envoyerFichier("/api/ia/verifier", "x.exe", Buffer.from("MZ"), { ua: "Mozilla/5.0" });
  assert.equal(refus.status, 415);
  assert.match(JSON.parse(refus.body).error, /Format/);
});

test("curl -F sans jeton personnel : refus en texte (401), message de l'équipe, 80 colonnes ; mauvais jeton = anonyme", async () => {
  for (const jeton of [null, "surf_" + "x".repeat(43), "pas-un-jeton"]) {
    const r = await envoyerFichier("/verifier?plain", "rapport.txt", Buffer.from(TEXTE), { jeton });
    assert.equal(r.status, 401, String(jeton));
    assert.match(r.type, /^text\/plain/);
    assert.ok(r.body.includes("Réservé à l'équipe : créez un jeton personnel depuis votre compte sur le site."));
    assert.ok(r.body.includes('-H "Authorization: Bearer <jeton>"'), "l'aide montre la bonne commande");
    assert.deepEqual(tropLongues(r.body), []);
    assert.doesNotMatch(r.body, /Vérification de/, "aucune analyse lancée");
  }
  // Le jeton maître (scripts) passe aussi.
  const fd = new FormData();
  fd.append("fichier", new Blob([Buffer.from(TEXTE)]), "a.txt");
  const maitre = await vraiFetch(`${base}/verifier?plain`, { method: "POST", body: fd, headers: { "User-Agent": "curl/8.5.0", "X-Forwarded-For": ip(), "X-Surf-Admin": "a" } });
  assert.equal(maitre.status, 200);
  await maitre.text();
  // Côté web, la même route JSON répond 401 connexion_requise.
  const web = await envoyerFichier("/api/ia/verifier", "a.md", Buffer.from(TEXTE), { ua: "Mozilla/5.0", jeton: null });
  assert.equal(web.status, 401);
  assert.equal(JSON.parse(web.body).code, "connexion_requise");
});

test("accueil et aide curl : commandes complètes avec la vraie adresse, -d, -F, Windows, ?plain", async () => {
  const id = premiereSession().id.slice(0, 8);
  for (const p of ["/", "/aide"]) {
    const r = await curl(`${p}?plain`);
    verifierEcran(r);
    for (const attendu of [`curl ${SITE}/spots`, `curl ${SITE}/spots/anglet-les-cavaliers`, `curl ${SITE}/sessions`,
      `curl ${SITE}/sessions/${id}`, `curl ${SITE}/stats`, `curl ${SITE}/vague`, `curl ${SITE}/sessions \\`,
      '-d "spot=anglet-les-cavaliers&duree=90&eau=trouble&dechets=oui"', "-F fichier=@rapport.pdf \\",
      'curl -H "Authorization: Bearer <jeton>" \\', "réservé à l'équipe", "jeton personnel", `${SITE}/verifier`,
      "curl.exe", "?plain"])
      assert.ok(r.body.includes(attendu), `${p} devrait contenir « ${attendu} »`);
  }
  const aide = (await curl("/aide?plain")).body;
  for (const v of ["claire ou trouble", "oui ou non", "bodyboard", "AAAA-MM-JJ", "de 1 à 600"]) assert.ok(aide.includes(v), v);
});

// ───────────────────────── Harmonisation ─────────────────────────

/** Lignes d'un cadre coupées par l'ellipse (texte trop long pour 80 colonnes). */
const coupees = (t) => t.split("\n").map((l) => E.sansAnsi(l)).filter((l) => /… │$/.test(l));

test("/ et /aide : aucun texte coupé, vouvoiement, adresses du web et du MCP, /sessions/<id> mis en avant", async () => {
  for (const p of ["/", "/aide", "/?plain", "/aide?plain"]) {
    const r = await curl(p);
    verifierEcran(r);
    assert.deepEqual(coupees(r.body), [], p);
    assert.doesNotMatch(r.body, /\b(Tape|Mets|ajoute|réessaie|passe par|Ta fiche|tu|ton|ta)\b/, `${p} : tutoiement`);
    assert.doesNotMatch(r.body, /\/session\//, `${p} : /sessions/<id>, l'adresse du web`);
  }
  const accueil = (await curl("/?plain")).body;
  assert.match(accueil, /Surfrider App/);
  assert.ok(accueil.includes(SITE) && accueil.includes("/mcp"));
  assert.ok(!accueil.includes("/docagent"), "l'ancienne page n'est plus annoncée");
  assert.match(accueil, /curl https?:\/\/\S+\/sessions\/[0-9a-f]{8}/);
});

test("fiche de démo et fiche non vérifiée : badges, déchets décrits, attribution Open-Meteo, 80 colonnes, < 1 s", async () => {
  const demo = db.createSession({
    spot_id: "biarritz-grande-plage", date: "2026-11-30", duree_min: 45, pseudo: "demo-surfeur",
    pollution: { dechets: true, dechets_description: "Bouteilles et filets de pêche emmêlés sur le haut de plage, au pied de la digue" },
  }, { source: "demo", statut: "verifiee" }).session;
  db.db.prepare("UPDATE sessions SET conditions = ? WHERE id = ?")
    .run(JSON.stringify({ houle: { hauteur_m: 1.2, periode_s: 10 }, recu_le: "2026-11-30T08:00:00Z" }), demo.id);
  const r = await curl(`/sessions/${demo.id.slice(0, 8)}?plain`);
  verifierEcran(r);
  assert.match(r.body, /◆ démo/);
  assert.match(r.body, /Déchets vus\s+Bouteilles et filets/);
  assert.match(r.body, /Données météo : Open-Meteo\.com/, "attribution sur l'écran d'une fiche");
  const liste = await curl("/sessions?plain");
  verifierEcran(liste);
  assert.match(liste.body, /◆ démo/);
  const stats = await curl("/stats?plain");
  verifierEcran(stats);
  assert.match(stats.body, /fiches de démo, jamais comptées/);
  assert.match(stats.body, /non vérifiées \(envoyées depuis un terminal\), comptées/);

  const poste = await curl("/sessions?plain", { method: "POST", body: "spot=hendaye-plage&duree=45" });
  verifierEcran(poste, { status: 201 });
  assert.match(poste.body, /Votre fiche/);
  assert.match(poste.body, /non vérifiée \(envoyée depuis un terminal\)/);
});
