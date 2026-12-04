// Tests du pipeline en mode dégradé (sans IA) : lancer avec `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { runPipeline } from "../src/documents/orchestrator.js";
import { KnowledgeBase } from "../src/documents/rag.js";
import { toMarkdown } from "../src/documents/export.js";

const CR = `# Compte rendu
Date : 03/12/2026
Le budget du projet est fixé à 1200 €. Le language retenu est JavaScript pour pour le front.
le design sera validé par Inès.
Le budget de 1500 € doit encore être validé.
- [ ] Karim : finir l'API avant le 04/12/2026`;

test("tous les agents répondent en mode dégradé", async () => {
  const events = [];
  const r = await runPipeline(CR, { onEvent: (e) => events.push(e.type) });
  assert.deepEqual(Object.keys(r.results).sort(), ["analyste", "coherence", "correcteur", "fiabilite", "structureur", "synthese"]);
  assert.ok(Object.values(r.runs).every((x) => x.mode === "dégradé"));
  assert.equal(events.at(-1), "done");
  assert.equal(r.ai.available, false);
});

test("le correcteur heuristique corrige les fautes courantes", async () => {
  const r = await runPipeline(CR, { agents: ["correcteur"] });
  const t = r.results.correcteur.texte_corrige;
  assert.match(t, /langage/);
  assert.doesNotMatch(t, /pour pour/);
});

test("la cohérence repère la contradiction de budget", async () => {
  const r = await runPipeline(CR, { agents: ["coherence"] });
  assert.ok(r.results.coherence.problemes.some((p) => p.type === "contradiction" && /budget/i.test(p.explication)));
});

test("le structureur extrait champs, dates et actions", async () => {
  const s = (await runPipeline(CR, { agents: ["structureur"] })).results.structureur;
  assert.ok(s.champs.some((c) => c.cle === "Date"));
  assert.ok(s.dates.length >= 2);
  assert.ok(s.actions.some((a) => /Karim/.test(a.action) && a.echeance === "04/12/2026"));
});

test("un texte sensationnaliste obtient un score de fiabilité bas", async () => {
  const f = (await runPipeline("INCROYABLE !!! 100% des gens le savent, aucun doute. Partagez !!!", { agents: ["fiabilite"] })).results.fiabilite;
  assert.ok(f.score_global < 45, `score ${f.score_global}`);
  assert.equal(f.verdict, "douteux");
});

test("les formulations absolues sont comptées, y compris « 100 % », « prouvé » et les majuscules", async () => {
  const nuance = async (t) => (await runPipeline(t, { agents: ["fiabilite"] })).results.fiabilite.criteres.find((c) => c.id === "nuance").justification;
  assert.match(await nuance("Une étude PROUVE que 100 % des plages sont contaminées."), /^2 formulation/);
  assert.match(await nuance("C'est prouvé, 100% sûr."), /^2 formulation/);
  assert.match(await nuance("Une prouvée, des prouvés."), /^2 formulation/);
  // Pas de faux positif dans un mot plus long.
  assert.match(await nuance("Une toux, des tousseurs, une approuvée."), /^0 formulation/);
});

test("fiabilité seule (Info ou intox) : l'agent analyste ne tourne pas, un appel au modèle de moins", async () => {
  const r = await runPipeline("Un texte à vérifier.", { agents: ["fiabilite"] });
  assert.deepEqual(Object.keys(r.runs), ["fiabilite"]);
  const vide = await runPipeline("Un texte.", { agents: [] });
  assert.deepEqual(Object.keys(vide.runs), ["analyste"], "sans agent demandé : l'analyse, comme avant");
});

test("le RAG retrouve le bon passage", () => {
  const kb = new KnowledgeBase();
  kb.add("regles", "La salle B12 accueille 30 personnes maximum.\n\nLe budget doit être validé par la direction.");
  assert.equal(kb.search("capacité salle B12")[0].id, "regles#1");
});

test("l'export Markdown contient toutes les sections", async () => {
  const md = toMarkdown(await runPipeline(CR));
  for (const h of ["## Synthèse", "## Analyse", "## Cohérence", "## Fiabilité", "## Données extraites", "## Corrections"]) assert.ok(md.includes(h), h);
});

test("sans modèle, le rapport atteste qu'aucune donnée ne sort de la machine", async () => {
  const r = await runPipeline("Le budget est de 10 €.");
  assert.equal(r.frugalite.confidentialite, "machine");
  assert.equal(r.frugalite.donnees_envoyees_hors_machine, "aucune");
});
