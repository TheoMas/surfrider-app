import { test } from "node:test";
import assert from "node:assert/strict";
import { CRITERES, indicesSurface, AGENTS } from "../src/documents/agents.js";

test("fiabilité : chaque critère dit ce que valent 0 et 10", () => {
  for (const c of CRITERES) assert.ok(c.bas && c.haut, c.id);
});

test("fiabilité : indices de manipulation repérés, une seule fois chacun", () => {
  const i = indicesSurface("URGENT !!! Toutes les plages sont TOXIQUES, ils ne veulent pas que vous le sachiez. Partagez avant que ce soit censuré !");
  const e = i.emotion.map((x) => x.toLowerCase());
  for (const m of ["urgent", "toxiques", "ils ne veulent pas que", "partagez", "avant que ce soit censuré"]) assert.ok(e.includes(m), m);
  assert.equal(e.filter((x) => x === "urgent").length, 1);
  assert.deepEqual(i.absolus.map((x) => x.toLowerCase()), ["toutes"]);
  assert.equal(indicesSurface("Selon l'ARS, 21 des 22 sites sont en qualité excellente.").emotion.length, 0);
  const cache = indicesSurface("Toutes les plages sont polluées et on nous le cache, ils nous mentent.").emotion.map((x) => x.toLowerCase());
  assert.ok(cache.includes("on nous le cache"), cache.join(" | "));
});

test("fiabilité sans modèle : rumeur notée plus bas qu'un texte sourcé et posé", () => {
  const rumeur = AGENTS.fiabilite.fallback({ text: "Toutes les plages sont contaminées, partagez avant que ce soit censuré !" });
  const neutre = AGENTS.fiabilite.fallback({ text: "Selon le classement 2025 de l'ARS, 21 des 22 sites suivis sont en qualité excellente." });
  const ton = (r) => r.criteres.find((c) => c.id === "neutralite").score;
  assert.ok(ton(rumeur) < ton(neutre));
  assert.ok(rumeur.score_global < neutre.score_global);
});
