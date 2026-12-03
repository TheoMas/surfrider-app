// Piste terminal (défi « curl-moi ça ») : chaque écran rendu, 80 colonnes, < 1 s, ?plain, en-têtes,
// POST /sessions par curl -d, limites, cache Open-Meteo (les écrans ne l'appellent jamais).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

let server, base, db, E, meteo;
const APPAREIL = "appareil_secret_terminal_0123456789";
const CLIENT_UUID = "3b241101-e2bb-4255-8caf-4136c566a962";
const SITE = "https://surfrider-app.nirox-server.com";

// Les écrans ne doivent JAMAIS appeler Open-Meteo : tout fetch du serveur pendant les tests est compté.
let appelsReseau = 0;
globalThis.fetch = async () => { appelsReseau++; throw new Error("réseau interdit dans les écrans"); };

before(async () => {
  Object.assign(process.env, {
    DOCAGENT_QUIET: "1", DOCAGENT_OFFLINE: "1", DOCAGENT_DB: ":memory:", DOCAGENT_PUBLIC: "1",
    DOCAGENT_ADMIN_TOKEN: "a", DOCAGENT_INTERNAL_TOKEN: "b",
    DOCAGENT_RATE_FICHES: "5/1m", DOCAGENT_RATE_LIGHT: "200/1m", DOCAGENT_TRUST_PROXY: "1",
  });
  const mod = await import("../src/server.js");
  db = mod.db;
  E = await import("../src/ecrans.js");
  meteo = await import("../src/meteo.js");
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
  assert.match(r.body, /Commandes/);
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

test("curl -d : limite DOCAGENT_RATE_FICHES sur l'IP réelle, partagée avec /api/fiches", async () => {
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
    // Seule la Marine API en panne : le vent est mis à jour, la houle d'avant reste.
    await meteo.rafraichirConditions(db, { fetchFn: fauxOpenMeteo({ marineEnPanne: true }).fetchFn });
    assert.equal(lire().houle.hauteur_m, 2.2);
    assert.equal(lire().vent.vitesse_kmh, 18);
    // Une exception réseau ne fait rien tomber.
    assert.equal(await meteo.rafraichirConditions(db, { fetchFn: async () => { throw new Error("ECONNRESET"); } }), 0);
  } finally { console.error = erreurs; }
  const r = await curl("/spots/hendaye-plage?plain");
  verifierEcran(r);
  assert.match(r.body, /Conditions de/);
});

test("marées : prochaine pleine et basse mer lues sur la hauteur d'eau horaire", () => {
  const time = Array.from({ length: 24 }, (_, h) => `2026-12-03T${String(h).padStart(2, "0")}:00`);
  const sea_level_height_msl = time.map((_, h) => Math.cos(((h - 3) / 12.4) * 2 * Math.PI));
  assert.deepEqual(meteo.marees({ time, sea_level_height_msl }, "2026-12-03T05:00"), { pleine_mer: "15:00", basse_mer: "09:00" });
  assert.deepEqual(meteo.marees(undefined, "2026-12-03T05:00"), { pleine_mer: null, basse_mer: null });
});

// ───────────────────────── Rendu ─────────────────────────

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
