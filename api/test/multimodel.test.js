// Deux faux serveurs Ollama (« pc » et « mac ») avec deux modèles différents.
// node --test lance chaque fichier dans son propre processus : on peut régler l'environnement ici.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

import { fakeLLM } from "./helpers/fake-llm.js";

let pc, mac;
before(async () => {
  pc = await fakeLLM({ model: "modele-a", number: 8, bool: true });
  mac = await fakeLLM({ model: "modele-b", number: 4, bool: false }); // le relecteur rejette les alertes
  delete process.env.DOCAGENT_OFFLINE;
  process.env.DOCAGENT_QUIET = "1";
  process.env.OLLAMA_URL = `pc=${pc.url}=modele-a,mac=${mac.url}=modele-b`;
});
after(async () => { await pc.close(); await mac.close(); });

test("chaque agent part sur la machine prévue", async () => {
  const { runPipeline } = await import("../src/documents/orchestrator.js");
  const r = await runPipeline("Le budget est de 10 €.");
  assert.ok(Object.values(r.runs).every((x) => x.mode === "ia"));
  assert.deepEqual(r.runs.analyste.served_by, ["pc · modele-a"]);
  assert.deepEqual(r.runs.structureur.served_by, ["pc · modele-a"]);
  assert.deepEqual(r.runs.correcteur.served_by, ["pc · modele-a"]);
  assert.deepEqual(r.runs.synthese.served_by, ["pc · modele-a"]);
  // le relecteur n'intervient que pour les seconds avis
  assert.deepEqual(r.runs.coherence.served_by.sort(), ["mac · modele-b", "pc · modele-a"]);
  assert.deepEqual(r.runs.fiabilite.served_by.sort(), ["mac · modele-b", "pc · modele-a"]);
  assert.equal(r.frugalite.donnees_envoyees_hors_machine, "aucune");
  assert.equal(r.ai.crossCheck, true);
});

test("la cohérence est relue par l'autre modèle, qui écarte l'alerte", async () => {
  const { runPipeline } = await import("../src/documents/orchestrator.js");
  const c = (await runPipeline("Le budget est de 10 €.", { agents: ["coherence"] })).results.coherence;
  assert.equal(c.detecte_par, "pc · modele-a");
  assert.deepEqual(c.verification, { statut: "vérifié", par: "mac · modele-b" });
  assert.equal(c.problemes.length, 0);
  assert.equal(c.ecartes.length, 1);
  assert.equal(c.score_coherence, 100);
});

test("la fiabilité combine deux avis et mesure leur désaccord", async () => {
  const { runPipeline } = await import("../src/documents/orchestrator.js");
  const f = (await runPipeline("Le budget est de 10 €.", { agents: ["fiabilite"] })).results.fiabilite;
  assert.equal(f.avis_independants, 2);
  assert.deepEqual(f.modeles.sort(), ["mac · modele-b", "pc · modele-a"]);
  const c = f.criteres[0];
  assert.equal(c.score, 6); // (8 + 4) / 2
  assert.equal(c.ecart, 4);
  assert.equal(f.score_global, 60);
  assert.equal(f.incertitude_points, 20); // demi-écart 2/10 → 20 points
  assert.equal(f.verdict, "à vérifier (les modèles divergent)"); // 40–80 chevauche les seuils
  assert.match(f.incertitudes[0], /divergent/);
});

test("si le PC tombe, tout bascule sur le Mac et il n'y a plus de second avis", async () => {
  const { ENDPOINTS, resetAI } = await import("../src/commun/llm.js");
  const { runPipeline } = await import("../src/documents/orchestrator.js");
  const realUrl = ENDPOINTS[0].url;
  ENDPOINTS[0].url = "http://127.0.0.1:1"; // PC injoignable
  try {
    const r = await runPipeline("Le budget est de 10 €.", { agents: ["fiabilite", "coherence"] });
    assert.deepEqual(r.runs.analyste.served_by, ["mac · modele-b"]);
    assert.equal(r.results.fiabilite.avis_independants, 1);
    assert.equal(r.results.coherence.verification.statut, "non vérifié");
    assert.equal(r.ai.endpoints[0].up, false);
  } finally {
    ENDPOINTS[0].url = realUrl;
    resetAI();
  }
});

test("classe un serveur Tailscale en réseau privé", async () => {
  const { privacySummary, ENDPOINTS } = await import("../src/commun/llm.js");
  ENDPOINTS.push({ name: "pc-distant", url: "http://100.101.102.103:11434", host: "100.101.102.103", model: "m", zone: "réseau privé", downUntil: 0 });
  const p = privacySummary(["100.101.102.103", "127.0.0.1"]);
  assert.equal(p.niveau, "réseau privé");
  assert.equal(p.texte, "uniquement vers pc-distant (réseau privé de l'équipe)");
  ENDPOINTS.pop();
});
