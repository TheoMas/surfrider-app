// Benchmark des modèles locaux pour DocAgent.
//   node bench/index.js                 → tous les modèles de bench/models.json
//   node bench/index.js qwen3:14b@pc    → seulement certains (modèle@machine)
// Chaque modèle tourne dans un processus séparé ; résultats dans bench/results/.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const { machines, runs } = JSON.parse(fs.readFileSync(path.join(here, "models.json"), "utf8"));
const filter = process.argv.slice(2);
const todo = runs.filter((r) => !filter.length || filter.includes(`${r.model}@${r.machine}`));
const outDir = path.join(here, "results");
fs.mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);

const results = [];
for (const r of todo) {
  const url = machines[r.machine];
  process.stderr.write(`▶ ${r.model} sur ${r.machine} (${r.roles.join(", ")})… `);
  const t0 = Date.now();
  const p = spawnSync(process.execPath, [path.join(here, "run-model.js"), url, r.model, r.roles.join(",")], { encoding: "utf8", maxBuffer: 1 << 26 });
  const line = p.stdout.trim().split("\n").pop();
  try {
    const res = { machine: r.machine, ...JSON.parse(line) };
    results.push(res);
    process.stderr.write(`${((Date.now() - t0) / 1000).toFixed(0)} s · ${JSON.stringify(res.scores)}\n`);
  } catch {
    process.stderr.write(`échec\n${p.stderr.slice(-800)}\n`);
    results.push({ machine: r.machine, model: r.model, erreur: p.stderr.slice(-800) });
  }
  fs.writeFileSync(path.join(outDir, `${stamp}.json`), JSON.stringify(results, null, 2));
}

// ── Tableau récapitulatif : dernier résultat connu pour chaque modèle@machine, toutes exécutions confondues ──
const latest = new Map();
for (const f of fs.readdirSync(outDir).filter((f) => f.endsWith(".json")).sort()) {
  for (const r of JSON.parse(fs.readFileSync(path.join(outDir, f), "utf8"))) if (r.scores) latest.set(`${r.model}@${r.machine}`, r);
}
const ok = [...latest.values()];
const lines = [`# Benchmark DocAgent — ${new Date().toLocaleString("fr-FR")}`, ""];
const table = (title, key, cols) => {
  const rows = ok.filter((r) => r.scores[key] != null).sort((a, b) => b.scores[key] - a.scores[key]);
  if (!rows.length) return;
  lines.push(`## ${title}`, "", `| Modèle | Machine | **Global** | ${cols.map((c) => c[1]).join(" | ")} | Validité JSON | Vitesse | Durée |`, `|---|---|---|${cols.map(() => "---|").join("")}---|---|---|`);
  for (const r of rows)
    lines.push(`| ${r.model} | ${r.machine} | **${r.scores[key]}** | ${cols.map((c) => r.scores[c[0]] ?? "—").join(" | ")} | ${r.scores.validite} | ${r.vitesse.tokens_par_s ?? "—"} tok/s | ${r.vitesse.duree_totale_s} s |`);
  lines.push("");
};
table("Rôle producteur (analyse, correction, détection, extraction)", "global_producteur", [["coherence", "Cohérence"], ["correcteur", "Correction"], ["structureur", "Extraction"], ["fiabilite", "Fiabilité"]]);
table("Rôle relecteur (vérification des alertes + second avis)", "global_relecteur", [["verification", "Vérification"], ["fiabilite", "Fiabilité"]]);
lines.push(
  "Notes sur 100. Producteur = 30 % cohérence (problèmes placés retrouvés, −10 par fausse alerte sur le document propre) + 20 % correction",
  "(70 % fautes corrigées, 30 % faits conservés) + 20 % extraction + 20 % fiabilité (bon côté du seuil 50, écart fiable/douteux) + 10 % JSON valide.",
  "Relecteur = 60 % alertes correctement confirmées ou écartées + 30 % fiabilité + 10 % JSON valide. Jeu de test : bench/cases.js."
);
fs.writeFileSync(path.join(outDir, `${stamp}.md`), lines.join("\n"));
fs.writeFileSync(path.join(here, "RESULTATS.md"), lines.join("\n"));
console.log(lines.join("\n"));
