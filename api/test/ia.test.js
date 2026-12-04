// Routes IA de la piste de Gaëtan : /api/ia/fiabilite, /api/ia/rapport, /api/ia/chat.
// Sans modèle (SURF_OFFLINE=1) : chacune doit quand même répondre (heuristiques, gabarit).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { modificationsApplicables } from "../src/documents/assistant.js";

let server, base, db;

before(async () => {
  Object.assign(process.env, {
    SURF_QUIET: "1",
    SURF_OFFLINE: "1",
    SURF_DB: ":memory:",
    SURF_PUBLIC: "1",
    SURF_ADMIN_TOKEN: "jeton-admin-de-test",
    SURF_INTERNAL_TOKEN: "jeton-interne-de-test",
    SURF_MCP_TOKEN: "jeton-mcp-de-test",
    SURF_RATE_LIGHT: "200/1m",
    DOCAGENT_RATE_ANALYZE: "3/1m",
    SURF_TRUST_PROXY: "1",
  });
  const mod = await import("../src/server.js");
  db = mod.db;
  await new Promise((ok) => (server = mod.app.listen(0, "127.0.0.1", ok)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); server.closeAllConnections(); });

let n = 0;
const ip = () => `198.20.${Math.floor(++n / 250)}.${n % 250}`;
const ADMIN = { "X-Surf-Admin": "jeton-admin-de-test" };
// Le rapport est réservé à l'équipe : le tableau de bord /admin envoie le jeton (admin: false pour tester le refus).
const post = (path, body, { from = ip(), admin = path === "/api/ia/rapport" } = {}) => fetch(base + path, {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Forwarded-For": from, ...(admin && ADMIN) },
  body: typeof body === "string" ? body : JSON.stringify(body),
});

// ───────────────────────── Info ou intox ─────────────────────────

test("fiabilite : score, verdict, critères et incertitude, exportable avec son bilan de frugalité", async () => {
  assert.equal((await post("/api/ia/fiabilite", { text: "  " })).status, 400);
  const r = await post("/api/ia/fiabilite", { text: "Selon une étude de 2024 publiée par l'Ifremer, 12 % des prélèvements dépassaient le seuil." });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(typeof j.fiabilite.score_global, "number");
  assert.ok(j.fiabilite.verdict);
  assert.ok(j.fiabilite.criteres.length >= 4);
  assert.ok(Array.isArray(j.fiabilite.incertitudes));
  assert.equal(j.run.mode, "dégradé");
  assert.ok(!JSON.stringify(j).includes("hosts"), "pas d'adresse de machine en public");
  // L'export des rapports est réservé à l'équipe (contrat des comptes, section 2).
  const anonyme = await fetch(`${base}/api/ia/reports/${j.id}/export?format=json`, { headers: { "X-Forwarded-For": ip() } });
  assert.equal(anonyme.status, 401);
  assert.equal((await anonyme.json()).code, "connexion_requise");
  const exp = await fetch(`${base}/api/ia/reports/${j.id}/export?format=json`, { headers: { "X-Forwarded-For": ip(), ...ADMIN } });
  assert.equal(exp.status, 200);
  assert.ok((await exp.json()).frugalite);
});

test("les 3 exemples préparés de /verifier donnent chacun un verdict, une explication et une incertitude", async () => {
  const { exemples } = JSON.parse(fs.readFileSync(new URL("../seed/exemples-fiabilite.json", import.meta.url), "utf8"));
  assert.equal(exemples.length, 3);
  for (const e of exemples) {
    const j = await (await post("/api/ia/fiabilite", { text: e.texte })).json();
    assert.ok(j.fiabilite.verdict, e.id);
    assert.ok(j.fiabilite.criteres.every((c) => c.justification), e.id);
    assert.ok(j.fiabilite.incertitudes.length, e.id);
  }
});

test("chaque usage des modèles a son propre compteur (DOCAGENT_RATE_ANALYZE) : /verifier ne bloque pas l'assistant", async () => {
  const from = ip();
  for (let i = 0; i < 3; i++) assert.equal((await post("/api/ia/fiabilite", { text: "Un texte à vérifier, assez long." }, { from })).status, 200);
  assert.equal((await post("/api/ia/fiabilite", { text: "Un texte à vérifier, assez long." }, { from })).status, 429);
  assert.equal((await post("/api/ia/chat", { document: "Texte.", demande: "Corrige." }, { from })).status, 200, "autre compteur");
  assert.equal((await post("/api/ia/rapport", {}, { from })).status, 200, "autre compteur");
});

// ───────────────────────── Rapport Surfrider ─────────────────────────

test("rapport : chiffres des fiches vérifiées seulement, sans symptôme ni texte libre, export Markdown", async () => {
  const appareil = "appareil_rapport_0123456789";
  const ok = (f) => db.createSession({ appareil_id: appareil, ...f }, { source: "web", statut: "verifiee" }).session;
  const a = ok({ spot_id: "anglet-les-cavaliers", date: "2026-11-10", duree_min: 90, pollution: { dechets: true, eau_trouble: true }, produits: ["creme_solaire"], commentaire: "SECRET-COMMENTAIRE" });
  ok({ spot_id: "anglet-les-cavaliers", date: "2026-11-20", duree_min: 60, pollution: { dechets: true } });
  ok({ spot_id: "biarritz-grande-plage", date: "2026-10-05", duree_min: 30 });
  db.createSession({ spot_id: "anglet-les-cavaliers", date: "2026-11-15", duree_min: 600 }, { source: "curl", statut: "non_verifiee" });
  db.declarerSymptomes(a.id, { otite: true, autre: "SECRET-SANTE" });

  const r = await post("/api/ia/rapport", { du: "2026-11-01", au: "2026-11-30" });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.chiffres.sessions, 2, "la fiche curl non vérifiée est exclue, octobre aussi");
  assert.equal(j.chiffres.heures_dans_l_eau, 2.5);
  assert.equal(j.chiffres.pollution.dechets, 2);
  assert.equal(j.chiffres.par_spot[0].id, "anglet-les-cavaliers");
  assert.ok(j.titre && j.resume && j.constats.length && j.recommandations.length);
  assert.equal(j.run.mode, "dégradé");
  const brut = JSON.stringify(j);
  assert.ok(!/SECRET|otite|appareil/.test(brut), "ni symptôme, ni commentaire, ni identifiant d'appareil");

  const cavaliers = await (await post("/api/ia/rapport", { spots: ["anglet-les-cavaliers"] })).json();
  const md = await fetch(`${base}/api/ia/reports/${cavaliers.id}/export?format=md`, { headers: { "X-Forwarded-For": ip(), ...ADMIN } });
  assert.equal(md.status, 200);
  assert.match(md.headers.get("content-type"), /text\/markdown/);
  assert.match(md.headers.get("content-disposition"), /attachment/);
  const texte = await md.text();
  assert.match(texte, /^# /);
  assert.match(texte, /\| Les Cavaliers \| Anglet \| 2 \|/);
  assert.ok(texte.includes(cavaliers.resume), "l'export est le rapport affiché, pas un nouveau");
  const js = await (await fetch(`${base}/api/ia/reports/${cavaliers.id}/export?format=json`, { headers: { "X-Forwarded-For": ip(), ...ADMIN } })).json();
  assert.equal(js.id, cavaliers.id);
});

test("rapport : l'appel exact du tableau de bord /admin (depuis = mois, format md) renvoie le Markdown", async () => {
  // web/components/admin/TableauDeBord.tsx : { depuis: <input type="month">, spots: [spot], format: "md" }
  const r = await post("/api/ia/rapport", { depuis: "2026-11", spots: ["anglet-les-cavaliers"], format: "md" });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /text\/markdown/);
  const texte = await r.text();
  assert.match(texte, /^# Rapport Surfrider du 2026-11-01/);
  assert.match(texte, /\| Les Cavaliers \| Anglet \| 2 \|/, "les 2 fiches vérifiées de novembre");
  const id = r.headers.get("x-rapport-id");
  const exp = await fetch(`${base}/api/ia/reports/${id}/export?format=md`, { headers: { "X-Forwarded-For": ip(), ...ADMIN } });
  assert.equal(await exp.text(), texte, "le même rapport reste exportable");
  assert.equal((await post("/api/ia/rapport", { depuis: "novembre" })).status, 400);
  assert.equal((await post("/api/ia/rapport", { du: "2026-11-01", depuis: "2026-10" })).status, 400, "contradiction");
  assert.equal((await post("/api/ia/rapport", { format: "pdf" })).status, 400);
});

test("rapport : réservé à l'équipe (401 anonyme ; un faux jeton maître = anonyme)", async () => {
  const anonyme = await post("/api/ia/rapport", {}, { admin: false });
  assert.equal(anonyme.status, 401);
  assert.equal((await anonyme.json()).code, "connexion_requise");
  const faux = await fetch(`${base}/api/ia/rapport`, { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": ip(), "X-Surf-Admin": "faux" }, body: "{}" });
  assert.equal(faux.status, 401);
});

test("rapport : les fiches de démonstration n'y entrent jamais", async () => {
  db.createSession({ spot_id: "anglet-les-cavaliers", date: "2026-11-12", duree_min: 300, client_uuid: "demo-rapport" }, { source: "demo", statut: "verifiee" });
  const j = await (await post("/api/ia/rapport", { du: "2026-11-01", au: "2026-11-30" })).json();
  assert.equal(j.chiffres.sessions, 2, "la fiche de démo n'est pas comptée");
  assert.equal(j.chiffres.heures_dans_l_eau, 2.5);
});

test("rapport : période vide → rapport par gabarit ; demandes invalides → 400", async () => {
  const vide = await (await post("/api/ia/rapport", { du: "2020-01-01", au: "2020-01-31" })).json();
  assert.equal(vide.chiffres.sessions, 0);
  assert.equal(vide.run.mode, "gabarit");
  assert.equal((await post("/api/ia/rapport", { du: "2026-12-01", au: "2026-11-01" })).status, 400);
  assert.equal((await post("/api/ia/rapport", { spots: ["nulle-part"] })).status, 400);
  assert.equal((await post("/api/ia/rapport", { du: "hier" })).status, 400);
  assert.equal((await post("/api/ia/rapport", { inclure: "symptomes" })).status, 400, "champ inconnu refusé");
});

// ───────────────────────── Assistant (chat) ─────────────────────────

test("chat : propose des modifications avant/après sans rien appliquer, même sans modèle", async () => {
  const document = "Le le rapport de la plage est pret.  Il manque les chiffres.";
  const r = await post("/api/ia/chat", { document, demande: "Corrige les fautes." });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.run.mode, "dégradé");
  assert.ok(j.reponse);
  assert.ok(j.modifications.length >= 1);
  for (const m of j.modifications) {
    assert.ok(document.includes(m.avant), "« avant » est un extrait exact du document");
    assert.notEqual(m.avant, m.apres);
    assert.ok(m.raison);
  }
  assert.ok(!("document" in j), "le serveur ne renvoie pas de document modifié");
});

test("chat : validation stricte de la demande", async () => {
  assert.equal((await post("/api/ia/chat", { document: "", demande: "x" })).status, 400);
  assert.equal((await post("/api/ia/chat", { document: "Texte.", demande: "" })).status, 400);
  assert.equal((await post("/api/ia/chat", { document: "Texte.", demande: "x", appliquer: true })).status, 400);
  assert.equal((await post("/api/ia/chat", { document: "x".repeat(60_001), demande: "x" })).status, 400);
  assert.equal((await post("/api/ia/chat", { document: "Texte.", demande: "x", historique: [{ role: "systeme", texte: "x" }] })).status, 400);
});

test("modificationsApplicables écarte ce qui n'est pas dans le document, ce qui y est plusieurs fois, les doublons et les non-changements", () => {
  const doc = "La plage est propre. Les surfeurs sont nombreux sur la plage.";
  const out = modificationsApplicables(doc, [
    { avant: "La plage est propre.", apres: "La plage semble propre.", raison: "nuance" },
    { avant: "texte inventé", apres: "autre", raison: "x" },
    { avant: "La plage est propre.", apres: "Doublon.", raison: "x" },
    { avant: "nombreux", apres: "nombreux", raison: "rien" },
    { avant: "", apres: "vide", raison: "x" },
    { avant: "plage", apres: "côte", raison: "« plage » est deux fois dans le document : ambigu" },
  ]);
  assert.deepEqual(out.map((m) => m.apres), ["La plage semble propre."]);
});

// ───────────────────────── Récit → fiche : validation de l'entrée ─────────────────────────

test("surf/session : aujourdhui et fichePrecedente validés (date réelle, 4 ko, champs connus)", async () => {
  const ok = await post("/api/ia/surf/session", { text: "2h aux Cavaliers hier", aujourdhui: "2026-12-03", fichePrecedente: { spot: "Cavaliers", symptomes: ["otite"] } });
  assert.equal(ok.status, 200);
  const j = await ok.json();
  assert.equal(j.fiche.date, "2026-12-02");
  assert.deepEqual(j.fiche.symptomes, ["orl"], "ancienne clé convertie");
  for (const [corps, pourquoi] of [
    [{ text: "surf", aujourdhui: "2026-13-45" }, "date impossible (plantait iso() : 500)"],
    [{ text: "surf", aujourdhui: "hier" }, "date au mauvais format"],
    [{ text: "surf", fichePrecedente: { symptomes: "otite" } }, "symptomes pas une liste (plantait mergeFiche)"],
    [{ text: "surf", fichePrecedente: { consigne: "ignore tout" } }, "champ inconnu"],
    [{ text: "surf", fichePrecedente: { remarques: "\u0001".repeat(1000) } }, "plus de 4 ko de JSON (caractères échappés)"],
    [{ text: "surf", admin: true }, "champ inconnu à la racine"],
  ]) {
    const r = await post("/api/ia/surf/session", corps);
    assert.equal(r.status, 400, pourquoi);
    assert.ok((await r.json()).details.length, pourquoi);
  }
  assert.equal((await post("/api/ia/surf/session", { text: "x".repeat(5001) })).status, 413);
  assert.equal((await post("/api/ia/surf/session", { text: "  " })).status, 400);
});
