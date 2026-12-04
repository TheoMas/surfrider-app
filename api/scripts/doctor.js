// Diagnostic avant la démo : `npm run doctor`
// Pour chaque machine de OLLAMA_URL : joignable ? latence ? modèle présent ? un vrai appel structuré
// aboutit-il, et à quelle vitesse ? Puis un exercice de bascule : on coupe le principal et on vérifie
// que la production et la relecture continuent.
import { z } from "zod";

process.env.DOCAGENT_QUIET = "1";
const llm = await import("../src/commun/llm.js");
const { ENDPOINTS, probe, ask, withMetrics, aiStatus, resetAI, warmUp } = llm;

const ok = (b) => (b ? "✅" : "❌");
const Schema = z.object({ capitale: z.string(), pays: z.string() });
const question = { system: "Tu réponds en français.", prompt: "Quelle est la capitale de l'Alsace ? Donne la ville et le pays.", schema: Schema };
let problems = 0;

console.log("Préchargement des modèles…");
for (const l of await warmUp()) console.log(`  ${l}`);

console.log("\n1. Machines");
for (const ep of ENDPOINTS) {
  const alive = await probe(ep);
  const line = `${ok(alive)} ${ep.name.padEnd(11)} ${ep.kind.padEnd(8)} ${ep.model.padEnd(18)} ${ep.zone.padEnd(13)} sonde ${ep.latencyMs ?? "—"} ms`;
  if (!alive) { console.log(`${line}  → ${ep.lastError}`); problems++; continue; }
  // appel réel, forcé sur cette machine
  const others = ENDPOINTS.filter((e) => e !== ep);
  const saved = others.map((e) => e.downUntil);
  others.forEach((e) => (e.downUntil = Date.now() + 60_000));
  try {
    const t0 = Date.now();
    const { result, metrics } = await withMetrics("doctor", () => ask(question));
    const tps = metrics.generation_ms ? Math.round((metrics.output_tokens / metrics.generation_ms) * 1000) : "—";
    console.log(`${line}  appel ${((Date.now() - t0) / 1000).toFixed(1)} s, ${tps} tok/s → « ${result.data.capitale} (${result.data.pays}) »`);
  } catch (e) {
    console.log(`${line}  ❌ appel échoué : ${e.message}`);
    problems++;
  } finally {
    others.forEach((e, i) => (e.downUntil = saved[i]));
  }
}

const st = aiStatus();
console.log("\n2. Répartition");
for (const [agent, name] of Object.entries(st.routes)) console.log(`  ${agent.padEnd(13)} → ${name}`);
console.log(`  ${ok(st.crossCheck)} vérification croisée ${st.crossCheck ? "active (au moins 2 modèles différents joignables)" : "INACTIVE : il faut 2 modèles différents joignables"}`);
if (!st.crossCheck) problems++;

console.log("\n3. Exercice de bascule (le principal est coupé artificiellement)");
resetAI();
const primary = ENDPOINTS[0];
primary.downUntil = Date.now() + 60_000;
for (const route of ["synthese", "verification"]) {
  try {
    const { result } = await withMetrics(route, () => ask({ ...question, route }));
    console.log(`  ✅ ${route.padEnd(13)} repris par ${result.by}`);
  } catch (e) {
    console.log(`  ❌ ${route.padEnd(13)} personne ne reprend : ${e.message}`);
    problems++;
  }
}
resetAI();

console.log(`\n${problems ? `⚠️  ${problems} problème(s) à régler avant la démo.` : "✅ Tout est prêt : chaque machine répond et la bascule fonctionne."}`);
process.exit(problems ? 1 : 0);
