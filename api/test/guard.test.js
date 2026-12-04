// Protection du site public : débit par IP, requêtes simultanées, plafond global,
// jeton d'administration, masquage des adresses internes, erreurs propres.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fakeLLM } from "./helpers/fake-llm.js";

let fake, server, base, guardMod;

before(async () => {
  fake = await fakeLLM({ model: "m" });
  fake.mode = "trickle"; // machine lente : une analyse occupe sa place quelques secondes
  fake.trickleMs = 3000;
  Object.assign(process.env, {
    SURF_QUIET: "1",
    SURF_PUBLIC: "1",
    SURF_ADMIN_TOKEN: "jeton-de-test",
    SURF_RATE_SURF: "2/1m",
    DOCAGENT_MAX_ANALYSES: "2",
    OLLAMA_URL: `terminator=${fake.url}=m`, // nom de machine qui ne doit jamais sortir en public
  });
  delete process.env.SURF_OFFLINE; // il faut de vrais appels (lents) au faux modèle
  const { app } = await import("../src/server.js");
  guardMod = await import("../src/commun/guard.js");
  await new Promise((ok) => (server = app.listen(0, "127.0.0.1", ok)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); server.closeAllConnections(); fake.close(); });

const post = (path, body, { ip, headers = {}, signal } = {}) =>
  fetch(base + path, {
    method: "POST",
    // Analyses réservées à l'équipe : le jeton maître par défaut ({ "X-Surf-Admin": "" } pour un anonyme).
    headers: { "Content-Type": "application/json", "X-Surf-Admin": "jeton-de-test", ...(ip && { "X-Forwarded-For": ip }), ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
    signal,
  });

/** Lance une analyse en flux et la garde ouverte : renvoie de quoi l'interrompre. */
async function analyseOuverte(ip) {
  const ctrl = new AbortController();
  const res = await post("/api/ia/analyze", { text: "Le budget est de 1200 €.", agents: ["analyste"] }, { ip, signal: ctrl.signal });
  return { res, stop: () => ctrl.abort() };
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

test("parseRate lit « 10/15m », « 2/1m », « 5/s » et retombe sur la valeur par défaut", () => {
  assert.deepEqual(guardMod.parseRate("10/15m"), { max: 10, windowMs: 900_000 });
  assert.deepEqual(guardMod.parseRate("5/s"), { max: 5, windowMs: 1000 });
  assert.deepEqual(guardMod.parseRate("n'importe quoi", "3/1h"), { max: 3, windowMs: 3_600_000 });
});

test("débit : au-delà de la limite par IP → 429 avec Retry-After, les autres IP passent", async () => {
  fake.mode = "ok";
  for (let i = 0; i < 2; i++) assert.equal((await post("/api/ia/surf/session", { text: "surf hier" }, { ip: "203.0.113.1" })).status, 200);
  const r = await post("/api/ia/surf/session", { text: "surf hier" }, { ip: "203.0.113.1" });
  assert.equal(r.status, 429);
  assert.ok(Number(r.headers.get("retry-after")) > 0);
  assert.match((await r.json()).error, /Trop de demandes/);
  assert.equal((await post("/api/ia/surf/session", { text: "surf hier" }, { ip: "203.0.113.2" })).status, 200);
  fake.mode = "trickle";
});

test("une seule analyse à la fois par IP ; la place se libère quand le client part", async () => {
  const a = await analyseOuverte("198.51.100.1");
  assert.equal(a.res.status, 200);
  const b = await post("/api/ia/analyze", { text: "autre" }, { ip: "198.51.100.1" });
  assert.equal(b.status, 429);
  assert.match((await b.json()).error, /déjà en cours/);
  a.stop();
  await pause(100);
  const c = await analyseOuverte("198.51.100.1");
  assert.equal(c.res.status, 200);
  c.stop();
  await pause(100);
});

test("plafond global : au-delà de DOCAGENT_MAX_ANALYSES → 503, puis ça repart", async () => {
  const a = await analyseOuverte("192.0.2.1");
  const b = await analyseOuverte("192.0.2.2");
  const c = await post("/api/ia/analyze", { text: "x" }, { ip: "192.0.2.3" });
  assert.equal(c.status, 503);
  assert.match((await c.json()).error, /occupés/);
  a.stop(); b.stop();
  await pause(100);
  const d = await analyseOuverte("192.0.2.3");
  assert.equal(d.res.status, 200);
  d.stop();
  await pause(100);
});

test("en public, /api/ia/status ne montre ni URL, ni IP, ni nom de machine : des rôles d'agents", async () => {
  const s = await (await fetch(`${base}/api/ia/status`)).json();
  const body = JSON.stringify(s);
  assert.doesNotMatch(body, /https?:\/\/|127\.0\.0\.1|terminator/i);
  assert.equal(s.ai.endpoints[0].name, "modèle principal");
  assert.equal(s.installedModels[0].name, "modèle principal");
  assert.deepEqual(s.roles.map((r) => r.id), ["analyste", "structureur", "coherence", "fiabilite", "correcteur", "synthese", "verification"]);
  for (const r of s.roles) assert.ok(r.label && r.role && r.pendant, r.id);
});

test("le rapport d'analyse ne contient pas d'adresse interne", async () => {
  fake.mode = "ok";
  const r = await post("/api/ia/analyze?format=json", { text: "Le budget est de 1200 €.", agents: ["analyste"] }, { ip: "192.0.2.50" });
  const body = await r.text();
  fake.mode = "trickle";
  assert.equal(r.status, 200);
  assert.match(body, /"served_by":\["modèle principal · m"\]/);
  assert.doesNotMatch(body, /127\.0\.0\.1|"hosts"|terminator/i);
});

test("une machine en panne : les messages d'erreur publics ne la nomment pas", async () => {
  fake.mode = "error500";
  const r = await post("/api/ia/analyze?format=json", { text: "Le budget est de 1200 €.", agents: ["analyste"] }, { ip: "192.0.2.51" });
  const body = await r.text();
  fake.mode = "trickle";
  assert.equal(r.status, 200);
  assert.doesNotMatch(body, /terminator|127\.0\.0\.1/i);
  await post("/api/ia/reset", {}, { headers: { "X-Surf-Admin": "jeton-de-test" } });
});

test("/api/ia/reset : 401 sans jeton (ou avec un faux), 200 avec le bon jeton", async () => {
  assert.equal((await post("/api/ia/reset", {}, { headers: { "X-Surf-Admin": "" } })).status, 401);
  assert.equal((await post("/api/ia/reset", {}, { headers: { "X-Surf-Admin": "mauvais-jeton" } })).status, 401);
  assert.equal((await post("/api/ia/reset", {}, { headers: { "X-Surf-Admin": "jeton-de-test" } })).status, 200);
});

test("corps trop gros → 413 et JSON invalide → 400, en JSON propre", async () => {
  const gros = await post("/api/ia/surf/session", { text: "x".repeat(300_000) }, { ip: "192.0.2.60" });
  assert.equal(gros.status, 413);
  assert.match((await gros.json()).error, /volumineux/);
  const casse = await post("/api/ia/surf/session", "{pas du json", { ip: "192.0.2.61" });
  assert.equal(casse.status, 400);
  assert.deepEqual(Object.keys(await casse.json()), ["error"]);
});

test("reserver (outils MCP) : débit, puis places partagées entre guards ; liberer() rend la place", async () => {
  const { guard } = await import("../src/commun/guard.js");
  const rate = { max: 3, windowMs: 60_000 };
  const a = guard({ name: "a", rate, perIp: 1, global: 2 });
  const b = guard({ name: "b", rate, perIp: 1, global: 2, slots: a.slots }); // mêmes GPU, autre compteur
  const r1 = a.reserver("10.0.0.1");
  assert.ok(r1.liberer);
  assert.match(b.reserver("10.0.0.1").erreur, /déjà en cours/, "1 à la fois par IP, tous usages confondus");
  const r2 = b.reserver("10.0.0.2");
  assert.ok(r2.liberer);
  assert.match(a.reserver("10.0.0.3").erreur, /occupés/, "plafond global partagé");
  r1.liberer(); r2.liberer();
  assert.equal(a.slots.total, 0);
  // Débit : compteurs séparés. 3 demandes permises par IP et par guard.
  for (let i = 0; i < 3; i++) a.reserver("10.0.0.8").liberer();
  assert.match(a.reserver("10.0.0.8").erreur, /Trop de demandes \(a\)/);
  const rb = b.reserver("10.0.0.8");
  assert.ok(rb.liberer, "le quota de b n'est pas consommé par a");
  rb.liberer();
});
