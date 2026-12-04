// Harmonisation : module commun (surf-commun.js), masquage des modèles, migration de la base et fiches de démo.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import * as C from "../src/surf/surf-commun.js";

process.env.SURF_QUIET = "1";
const ici = path.dirname(new URL(import.meta.url).pathname);
const FIXTURE_DEMO = path.join(ici, "fixtures", "sessions-demo.json");
const SPOTS = JSON.parse(fs.readFileSync(path.join(ici, "..", "seed", "spots.json"), "utf8")).spots;

// ───────────────────────── surf-commun.js ─────────────────────────

test("vocabulaire : clés finales des symptômes, disciplines et pollutions alignées sur le zod", async () => {
  assert.deepEqual(C.SYMPTOMES.map((s) => s.cle), ["gastro", "irritation", "conjonctivite", "orl", "autre"]);
  const h = await import("../src/surf/surf-heuristiques.js");
  assert.deepEqual(h.SYMPTOMES, C.SYMPTOMES.map((s) => s.cle));
  assert.deepEqual(h.ACTIVITES, C.DISCIPLINES.map((d) => d.cle));
  assert.deepEqual(C.POLLUTIONS.map((p) => p.cle), ["dechets", "eau_trouble", "odeur", "mousse_ou_irisation"]);
  for (const l of [...C.SYMPTOMES, ...C.DISCIPLINES, ...C.POLLUTIONS]) assert.ok(l.libelle && /^[A-ZÉ]/.test(l.libelle), l.cle);
  const { SessionInput } = await import("../src/fiches/fiches.js");
  const base = { spot_id: "hendaye-plage", date: "2026-12-01" };
  for (const d of C.DISCIPLINES) assert.ok(SessionInput.safeParse({ ...base, discipline: d.cle }).success, d.cle);
  for (const p of C.POLLUTIONS) assert.ok(SessionInput.safeParse({ ...base, pollution: { [p.cle]: true } }).success, p.cle);
});

test("formats : durée, nombre, houle, dates fr-FR, valeur absente « — »", () => {
  assert.equal(C.duree(90), "1 h 30");
  assert.equal(C.duree(60), "1 h");
  assert.equal(C.duree(45), "45 min");
  assert.equal(C.duree(125), "2 h 05");
  assert.equal(C.duree(null), "—");
  assert.equal(C.nombre(1.5), "1,5");
  assert.equal(C.nombre(2), "2");
  assert.equal(C.nombre(14.25, 1), "14,3");
  assert.equal(C.nombre(null), "—");
  assert.equal(C.nombre(Number.NaN), "—");
  assert.equal(C.houle(1.5, 11), "1,5 m · 11 s");
  assert.equal(C.houle(1.5), "1,5 m");
  assert.equal(C.houle(null), "—");
  assert.equal(C.dateCourte("2026-12-04"), "4 déc.");
  assert.equal(C.dateLongue("2026-12-04"), "4 décembre 2026");
  assert.equal(C.dateCourte("2026-02-31"), "—");
  assert.equal(C.dateLongue(null), "—");
});

test("libelleStatut : démo, non vérifiée (envoyée depuis un terminal), ou rien", () => {
  assert.equal(C.libelleStatut({ source: "demo", statut: "verifiee" }), "démo");
  assert.equal(C.libelleStatut({ source: "curl", statut: "non_verifiee" }), "non vérifiée (envoyée depuis un terminal)");
  assert.equal(C.libelleStatut({ source: "web", statut: "verifiee" }), null);
  assert.equal(C.libelleStatut(null), null);
});

test("versSession : textes tronqués, entiers arrondis et bornés, durée 1..600, jamais de symptômes ; corps valide", async () => {
  const { SessionInput } = await import("../src/fiches/fiches.js");
  const f = C.versSession({
    spot: "Cavaliers", date: "2026-12-01", heure_debut: "9h", heure_fin: "11:00", duree_minutes: 900.4, activite: "surf",
    frequentation: { baigneurs: 12.6, pratiquants: 99999, bateaux_peche: -3, bateaux_loisir: 800, bateaux_voile: null },
    produits: ["creme_solaire", "creme_solaire"],
    pollution: { dechets: true, dechets_description: "x".repeat(500), eau_trouble: null, autre: "  " },
    symptomes: ["orl"], remarques: "y".repeat(3000),
  }, { spot_id: "anglet-les-cavaliers", pseudo: "Léa" });
  assert.equal(f.spot_id, "anglet-les-cavaliers");
  assert.equal(f.heure_debut, undefined, "heure au mauvais format écartée");
  assert.equal(f.heure_fin, "11:00");
  assert.equal(f.duree_min, 600);
  assert.equal(f.discipline, "surf");
  assert.deepEqual(f.frequentation, { baigneurs: 13, pratiquants: 5000, bateaux_peche: 0, bateaux_loisir: 500 });
  assert.deepEqual(f.produits, ["creme_solaire"]);
  assert.equal(f.pollution.dechets_description.length, 200);
  assert.ok(!("autre" in f.pollution) && !("eau_trouble" in f.pollution));
  assert.equal(f.commentaire.length, 1000);
  assert.equal(f.pseudo, "Léa");
  assert.ok(!("symptomes" in f));
  assert.ok(SessionInput.safeParse(f).success, JSON.stringify(SessionInput.safeParse(f).error?.issues));
  assert.equal(C.versSession({ duree_minutes: 0.2 }).duree_min, 1);
  assert.deepEqual(C.versSession(null), {});
});

test("trouverSpot : nom, ville, contradiction → null ; rechercherSpot donne les candidats", () => {
  assert.equal(C.trouverSpot("les Cavaliers", SPOTS)?.id, "anglet-les-cavaliers");
  assert.equal(C.trouverSpot("Cavaliers d'Anglet", SPOTS)?.id, "anglet-les-cavaliers");
  assert.equal(C.trouverSpot({ spot: "Grande Plage", ville: "Biarritz" }, SPOTS)?.id, "biarritz-grande-plage");
  assert.equal(C.trouverSpot({ nom: "La Gravière", ville: null }, SPOTS)?.id, "hossegor-la-graviere");
  assert.equal(C.trouverSpot({ spot: null, ville: "Tarnos" }, SPOTS)?.id, "tarnos-plage", "ville à un seul spot");
  assert.equal(C.trouverSpot({ spot: null, ville: "Anglet" }, SPOTS), null, "ville à plusieurs spots : on ne devine pas");
  assert.equal(C.trouverSpot("Grande Plage d'Anglet", SPOTS), null, "contradiction");
  assert.equal(C.trouverSpot("", SPOTS), null);
  assert.equal(C.trouverSpot("Atlantide", SPOTS), null);
  const r = C.rechercherSpot(SPOTS, { spot: "Grande Plage", ville: "Anglet" });
  assert.ok(r.candidats.some((x) => x.id === "biarritz-grande-plage") && r.candidats.some((x) => x.id === "anglet-les-cavaliers"));
});

// ───────────────────────── Aucun nom de machine ─────────────────────────

test("public : modèles sans chemin de fichier, sans URL ni nom de machine", async () => {
  const save = process.env.SURF_PUBLIC;
  process.env.SURF_PUBLIC = "1";
  try {
    const g = await import("../src/commun/guard.js");
    assert.equal(g.nomModele("/home/equipe/modeles/gpt-oss-20b-Q4_K_M.gguf"), "gpt-oss-20b-Q4_K_M");
    assert.equal(g.nomModele("C:\\modeles\\gemma.gguf"), "gemma");
    assert.equal(g.nomModele("qwen3:14b"), "qwen3:14b");
    const pub = g.publicModels([{ name: "principal", url: "http://100.64.0.2:30000", wanted: "/home/x/modeles/m.gguf", models: ["/home/x/modeles/m.gguf", "/home/x/modeles/m.gguf", "autre:7b"] }]);
    const txt = JSON.stringify(pub);
    assert.doesNotMatch(txt, /\/home|modeles\/|100\.64|http/);
    assert.deepEqual(pub[0].models, ["m", "autre:7b"]);
    assert.equal(pub[0].wanted, "m");
    assert.equal(g.scrub("fichier /home/x/modeles/m.gguf introuvable sur 100.64.0.2:8080"), "fichier [fichier] introuvable sur [adresse interne]");
    const st = g.publicStatus({ endpoints: [{ name: "principal", url: "http://h:1", host: "h", model: "/srv/llm/modele.gguf", events: [] }], routes: {} });
    assert.equal(st.endpoints[0].model, "modele");
    assert.ok(!("url" in st.endpoints[0]) && !("host" in st.endpoints[0]));
  } finally {
    save === undefined ? delete process.env.SURF_PUBLIC : (process.env.SURF_PUBLIC = save);
  }
});

test("aucune sortie publique de src/ ne cite un nom de machine", () => {
  const dir = path.join(ici, "..", "src");
  for (const f of fs.readdirSync(dir, { recursive: true }).filter((x) => x.endsWith(".js"))) {
    const t = fs.readFileSync(path.join(dir, f), "utf8");
    assert.doesNotMatch(t, /terminator|macbook|\basus\b|\bgx10\b/i, f);
  }
});

// ───────────────────────── Migration et fiches de démo ─────────────────────────

const ANCIEN_SCHEMA = fs.readFileSync(path.join(ici, "fixtures", "schema-ancien.sql"), "utf8");
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "surf-api-")), "fiches.db");

test("migration : une base à l'ancien schéma accepte 'demo', garde ses lignes et ses symptômes ; idempotente", async () => {
  const fichier = tmp();
  const ancien = new DatabaseSync(fichier);
  ancien.exec(ANCIEN_SCHEMA);
  ancien.exec("INSERT INTO spots (id, nom, ville, lat, lon) VALUES ('hendaye-plage', 'Hendaye Plage', 'Hendaye', 43.37, -1.77)");
  ancien.exec(`INSERT INTO sessions (id, client_uuid, appareil_id, pseudo, spot_id, date, duree_min, produits, pollution, source, statut, cree_le)
    VALUES ('s1', 'c1', 'appareil', 'Léa', 'hendaye-plage', '2026-11-01', 60, '[]', '{"dechets":true}', 'web', 'verifiee', '2026-11-01 10:00:00'),
           ('s2', NULL, NULL, NULL, 'hendaye-plage', '2026-11-02', 30, '[]', '{}', 'curl', 'non_verifiee', '2026-11-02 10:00:00')`);
  ancien.exec("INSERT INTO symptomes (session_id, consentement_le, otite, gastro) VALUES ('s1', '2026-11-01 11:00:00', 1, 1)");
  assert.throws(() => ancien.exec("INSERT INTO sessions (id, spot_id, date, source, statut) VALUES ('x', 'hendaye-plage', '2026-11-03', 'demo', 'verifiee')"), /CHECK/);
  ancien.close();

  const { openDb } = await import("../src/commun/db.js");
  for (let tour = 0; tour < 2; tour++) { // deux démarrages : la migration ne refait rien la seconde fois
    const db = openDb(fichier);
    assert.equal(db.db.prepare("SELECT COUNT(*) AS n FROM sessions").get().n, 2 + tour);
    const s1 = db.db.prepare("SELECT * FROM sessions WHERE id = 's1'").get();
    assert.equal(s1.pseudo, "Léa");
    assert.equal(s1.appareil_id, "appareil");
    assert.equal(s1.cree_le, "2026-11-01 10:00:00");
    const sy = db.db.prepare("SELECT * FROM symptomes WHERE session_id = 's1'").get();
    assert.equal(sy?.otite, 1, "les symptômes n'ont pas été supprimés en cascade");
    assert.equal(sy.conjonctivite, 0, "colonne ajoutée");
    assert.equal(db.db.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
    assert.ok(db.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'sessions_spot_date'").get());
    if (tour === 0) db.createSession({ spot_id: "hendaye-plage", date: "2026-11-03", client_uuid: "demo-x" }, { source: "demo", statut: "verifiee" });
    db.db.exec("DELETE FROM sessions WHERE id = 's1'"); // la clé étrangère cascade toujours
    assert.equal(db.db.prepare("SELECT COUNT(*) AS n FROM symptomes").get().n, 0);
    db.db.exec(`INSERT INTO sessions (id, client_uuid, appareil_id, pseudo, spot_id, date, duree_min, produits, pollution, source, statut, cree_le)
      VALUES ('s1', 'c1', 'appareil', 'Léa', 'hendaye-plage', '2026-11-01', 60, '[]', '{}', 'web', 'verifiee', '2026-11-01 10:00:00')`);
    db.db.exec("INSERT INTO symptomes (session_id, consentement_le, otite) VALUES ('s1', '2026-11-01 11:00:00', 1)");
    db.close();
  }
});

test("migration : sessions.compte_id ajoutée (NULL) et indexée sur une base au schéma actuel, lignes gardées ; idempotente", async () => {
  const fichier = tmp();
  const COLONNE = /^\s*compte_id\s+TEXT REFERENCES comptes\(id\) ON DELETE SET NULL.*\n/m; // celle de sessions seulement
  const sansCompte = fs.readFileSync(new URL("../src/commun/schema.sql", import.meta.url), "utf8").replace(COLONNE, "");
  assert.doesNotMatch(sansCompte, COLONNE);
  const ancien = new DatabaseSync(fichier);
  ancien.exec(sansCompte);
  ancien.exec("INSERT INTO spots (id, nom, ville, lat, lon) VALUES ('hendaye-plage', 'Hendaye Plage', 'Hendaye', 43.37, -1.77)");
  ancien.exec(`INSERT INTO sessions (id, spot_id, date, source, statut) VALUES ('d1', 'hendaye-plage', '2026-11-01', 'demo', 'verifiee')`);
  ancien.close();
  const { openDb } = await import("../src/commun/db.js");
  for (let tour = 0; tour < 2; tour++) {
    const db = openDb(fichier);
    const s = db.db.prepare("SELECT * FROM sessions WHERE id = 'd1'").get();
    assert.ok("compte_id" in s);
    assert.equal(s.compte_id, null);
    assert.ok(db.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'sessions_compte'").get());
    assert.ok(!("compte_id" in db.getSession("d1")), "jamais exposée par le sérialiseur public");
    db.close();
  }
});

test("fiches de démo : chargées une seule fois, source demo, statut verifiee, cree_le du fichier, symptômes jamais", async () => {
  const { openDb } = await import("../src/commun/db.js");
  const { chargerSessionsDemo } = await import("../src/fiches/fiches.js");
  const brut = JSON.parse(fs.readFileSync(FIXTURE_DEMO, "utf8")).sessions;
  const db = openDb(":memory:");
  const b1 = chargerSessionsDemo(db, FIXTURE_DEMO);
  assert.deepEqual(b1, { inserees: brut.length, deja_la: 0, refusees: 0 });
  const b2 = chargerSessionsDemo(db, FIXTURE_DEMO);
  assert.deepEqual(b2, { inserees: 0, deja_la: brut.length, refusees: 0 }, "idempotent sur client_uuid");
  const rows = db.db.prepare("SELECT * FROM sessions").all();
  assert.equal(rows.length, brut.length);
  assert.ok(rows.every((r) => r.source === "demo" && r.statut === "verifiee" && r.appareil_id === null && r.conditions === null));
  const premiere = rows.find((r) => r.client_uuid === brut[0].client_uuid);
  assert.equal(premiere.cree_le, new Date(brut[0].cree_le).toISOString().replace("T", " ").slice(0, 19));
  assert.equal(db.db.prepare("SELECT COUNT(*) AS n FROM symptomes").get().n, 0);
  assert.equal(db.stats().sessions, 0, "jamais dans les agrégats");
  assert.equal(db.stats().demo, brut.length);
  assert.equal(db.exportRows({ inclureNonVerifiees: true }).length, 0, "jamais dans l'export");
  assert.equal(db.bilanPeriode({}).sessions, 0, "jamais dans le rapport");
  assert.ok(db.listSessions({ limit: 50 }).every((s) => s.source === "demo"), "visibles dans les listes");
  // Fichier absent ou illisible, entrée invalide : rien ne casse.
  assert.deepEqual(chargerSessionsDemo(db, "/nulle/part.json"), { inserees: 0, deja_la: 0, refusees: 0 });
  const mauvais = path.join(path.dirname(tmp()), "demo.json");
  fs.writeFileSync(mauvais, JSON.stringify({ sessions: [{ client_uuid: "demo-z", spot_id: "atlantide", date: "2026-11-01" }, { spot_id: "hendaye-plage", date: "2026-11-01" }, { client_uuid: "demo-y", spot_id: "hendaye-plage", date: "2026-11-01", symptomes: ["orl"] }] }));
  const erreurs = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(chargerSessionsDemo(db, mauvais), { inserees: 0, deja_la: 0, refusees: 3 });
    fs.writeFileSync(mauvais, "{ pas du json");
    assert.deepEqual(chargerSessionsDemo(db, mauvais), { inserees: 0, deja_la: 0, refusees: 0 });
  } finally { console.error = erreurs; }
  db.close();
});
