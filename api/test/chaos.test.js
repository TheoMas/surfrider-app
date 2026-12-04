// Tests de panne : chaque scénario casse une machine et vérifie que l'analyse survit,
// vite, et que la machine revient quand elle va mieux.
// Délais raccourcis (centaines de ms) pour que les tests restent rapides.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { fakeLLM } from "./helpers/fake-llm.js";

let pc, terminator, mac, llm, orch;
const Schema = z.object({ tldr: z.string() });
const askOnce = (route = "synthese") => llm.withMetrics(route, () => llm.ask({ system: "s", prompt: "p", schema: Schema }));

before(async () => {
  pc = await fakeLLM({ model: "qwen", text: "pc" });
  terminator = await fakeLLM({ kind: "llamacpp", model: "gptoss", text: "terminator" });
  mac = await fakeLLM({ model: "gemma", text: "mac" });
  Object.assign(process.env, {
    OLLAMA_URL: `pc=${pc.url}=qwen,terminator=llamacpp+${terminator.url}=gptoss,mac=${mac.url}=gemma`,
    DOCAGENT_FIRST_TOKEN_MS: "300",
    DOCAGENT_IDLE_MS: "300",
    DOCAGENT_TIMEOUT_MS: "3000",
    DOCAGENT_QUEUE_MS: "1500",
    DOCAGENT_PROBE_MS: "300",
    DOCAGENT_PARALLEL: "pc=1",
    DOCAGENT_QUIET: "1",
  });
  delete process.env.DOCAGENT_OFFLINE;
  llm = await import("../src/commun/llm.js");
  orch = await import("../src/documents/orchestrator.js");
});
after(async () => { for (const f of [pc, terminator, mac]) await f.close(); });
beforeEach(() => {
  for (const f of [pc, terminator, mac]) { f.mode = "ok"; f.delayMs = 0; }
  llm.resetAI();
});

const timed = async (fn) => { const t0 = Date.now(); const r = await fn(); return [r, Date.now() - t0]; };

for (const [mode, attendu] of [
  ["hang", /aucune réponse après 0.3 s/],
  ["stall", /flux interrompu/],
  ["die", /connexion coupée|flux incomplet|flux interrompu/],
  ["error500", /erreur 500/],
]) {
  test(`PC en panne (${mode}) : bascule sur la machine suivante, et le PC est écarté`, async () => {
    pc.mode = mode;
    const [{ result, metrics }, ms] = await timed(() => askOnce());
    assert.equal(result.data.tldr, "terminator");
    assert.deepEqual(metrics.served_by, ["terminator · gptoss"]);
    assert.ok(ms < 1500, `bascule en ${ms} ms`);
    const pcStatus = llm.aiStatus().endpoints[0];
    assert.equal(pcStatus.up, false);
    assert.match(pcStatus.lastError, attendu);
    // appel suivant : le PC n'est même plus essayé
    const before = pc.calls;
    await askOnce();
    assert.equal(pc.calls, before);
  });
}

test("réponse mal formée : on passe à un autre modèle sans écarter la machine", async () => {
  pc.mode = "badjson";
  const { result } = await askOnce();
  assert.equal(result.data.tldr, "terminator");
  assert.equal(llm.aiStatus().endpoints[0].up, true);
});

test("toutes les réponses mal formées : seconde chance sur la machine préférée", async () => {
  for (const f of [pc, terminator, mac]) f.mode = "badjson";
  const before = pc.calls;
  await assert.rejects(askOnce(), /JSON invalide.*2e essai/);
  assert.equal(pc.calls - before, 2);
});

test("le relecteur figé : la vérification passe sur le Mac (autre famille de modèle)", async () => {
  terminator.mode = "hang";
  const r = await orch.runPipeline("Le budget est de 10 €.", { agents: ["coherence"] });
  assert.equal(r.runs.coherence.mode, "ia");
  assert.ok(r.runs.coherence.served_by.includes("mac · gemma"));
  assert.ok(!r.runs.coherence.served_by.includes("terminator · gptoss"));
});

test("toutes les machines figées : l'analyse répond quand même (heuristiques), en temps borné", async () => {
  for (const f of [pc, terminator, mac]) f.mode = "hang";
  const [r, ms] = await timed(() => orch.runPipeline("Le budget est de 10 €. Le budget est de 12 €.", {}));
  assert.ok(Object.values(r.runs).every((x) => x.mode === "dégradé"));
  assert.ok(r.results.coherence.problemes.length > 0);
  assert.ok(ms < 2000, `réponse en ${ms} ms`);
});

test("la sonde de santé écarte une machine figée puis la réintègre quand elle revient", async () => {
  pc.mode = "hang";
  await llm.probeAll();
  assert.equal(llm.aiStatus().endpoints[0].up, false);
  pc.mode = "ok";
  await llm.probeAll();
  assert.equal(llm.aiStatus().endpoints[0].up, true);
  const { metrics } = await askOnce();
  assert.deepEqual(metrics.served_by, ["pc · qwen"]);
});

test("la sonde détecte un modèle absent sur une machine joignable", async () => {
  const lonely = await fakeLLM({ model: "autre", models: ["autre"] });
  const ep = { ...llm.ENDPOINTS[2], url: lonely.url, model: "gemma", downUntil: 0, events: [], waiters: [] };
  await llm.probe(ep);
  assert.ok(Date.now() < ep.downUntil);
  assert.match(ep.lastError, /modèle « gemma » absent/);
  await lonely.close();
});

test("file d'attente : jamais plus d'appels simultanés que la limite de la machine", async () => {
  pc.delayMs = 100;
  pc.maxConcurrent = 0;
  const results = await Promise.all(Array.from({ length: 4 }, () => askOnce()));
  assert.equal(pc.maxConcurrent, 1); // DOCAGENT_PARALLEL=pc=1
  assert.ok(results.every((r) => r.metrics.served_by[0] === "pc · qwen"));
});

test("file d'attente trop longue : la requête part sur une autre machine", async () => {
  pc.mode = "trickle"; // le PC est sain mais occupé (réponse longue) sur son unique place
  pc.trickleMs = 2500;
  const blocker = askOnce();
  await new Promise((r) => setTimeout(r, 50));
  const [{ metrics }, ms] = await timed(() => askOnce());
  assert.deepEqual(metrics.served_by, ["terminator · gptoss"]);
  assert.ok(ms >= 1400 && ms < 2400, `bascule après ${ms} ms d'attente`); // DOCAGENT_QUEUE_MS=1500
  assert.equal(llm.aiStatus().endpoints[0].up, true); // occupé n'est pas en panne
  assert.deepEqual((await blocker).metrics.served_by, ["pc · qwen"]); // la longue réponse aboutit quand même
});

test("annulation (client parti) : les appels en cours sont interrompus, rien n'est relancé ailleurs", async () => {
  pc.delayMs = 2000;
  const ctrl = new AbortController();
  const abortedBefore = pc.aborted;
  const termCalls = terminator.calls;
  setTimeout(() => ctrl.abort(), 100);
  const [r, ms] = await timed(() => orch.runPipeline("Texte.", { agents: ["synthese"], signal: ctrl.signal }));
  assert.ok(ms < 1000, `arrêt en ${ms} ms`);
  assert.equal(r.runs.analyste.mode, "annulé");
  assert.equal(r.runs.synthese, undefined); // pas lancé après l'annulation
  await new Promise((res) => setTimeout(res, 50));
  assert.equal(pc.aborted - abortedBefore, 1); // la requête HTTP a bien été coupée côté serveur
  assert.equal(terminator.calls, termCalls); // aucune bascule pour une annulation
});
