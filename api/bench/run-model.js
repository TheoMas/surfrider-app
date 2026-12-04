// Évalue UN modèle sur UN serveur Ollama. Lancé par bench/index.js dans un processus séparé
// (la configuration des serveurs est lue au chargement de src/commun/llm.js).
//   node bench/run-model.js <url> <modèle> <producteur,relecteur>
// Affiche le résultat en JSON sur la dernière ligne de stdout.
import { DOCUMENTS, FIABILITE, VERIFICATION, KNOWLEDGE } from "./cases.js";

const [url, model, rolesArg = "producteur,relecteur"] = process.argv.slice(2);
const roles = rolesArg.split(",");
process.env.OLLAMA_URL = `bench=${url}=${model}`;
delete process.env.DOCAGENT_OFFLINE;
process.env.DOCAGENT_TIMEOUT_MS ??= "240000";

const { AGENTS, verifierAlertes } = await import("../src/documents/agents.js");
const { withMetrics, warmUp } = await import("../src/commun/llm.js");
const { KnowledgeBase } = await import("../src/documents/rag.js");

// ── Correspondance tolérante ──
const norm = (s) =>
  String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/(\d)[\s  .](?=\d{3}\b)/g, "$1").replace(/\s+/g, " ");
const matches = (text, any) => { const t = norm(text); return any.some((g) => g.every((w) => t.includes(norm(w)))); };
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);

const kb = new KnowledgeBase();
kb.add("reglement", KNOWLEDGE);

const totals = { calls: 0, failures: 0, output_tokens: 0, generation_ms: 0, wall_ms: 0 };
const failures = [];
async function run(agentId, fn) {
  const t0 = Date.now();
  totals.calls++;
  try {
    const { result, metrics } = await withMetrics(agentId, fn);
    totals.output_tokens += metrics.output_tokens;
    totals.generation_ms += metrics.generation_ms;
    return result;
  } catch (e) {
    totals.failures++;
    failures.push(`${agentId} : ${e.message}`);
    return null;
  } finally {
    totals.wall_ms += Date.now() - t0;
  }
}

const load = await warmUp();
const detail = {};
const scores = {};

if (roles.includes("producteur")) {
  const corr = { fixes: 0, fixesTotal: 0, facts: 0, factsTotal: 0 };
  const coh = { found: 0, total: 0, fpClean: 0, alertes: 0 };
  const struct = { found: 0, total: 0 };
  detail.documents = [];
  for (const d of DOCUMENTS) {
    const ctx = { text: d.text, knowledge: kb.search(d.text.slice(0, 1500), 4) };
    ctx.analysis = await run("analyste", () => AGENTS.analyste.ai(ctx));
    const c = await run("correcteur", () => AGENTS.correcteur.ai(ctx));
    const k = await run("coherence", () => AGENTS.coherence.ai(ctx));
    const s = await run("structureur", () => AGENTS.structureur.ai(ctx));
    const out = { id: d.id };

    // Correcteur : fautes corrigées + faits conservés
    const corrected = c?.texte_corrige ?? "";
    for (const f of d.fixes) {
      corr.fixesTotal++;
      const ok = c && (f.not ? !norm(corrected).includes(norm(f.not)) : f.caseSensitive ? corrected.includes(f.caseSensitive) : matches(corrected, f.any));
      if (ok) corr.fixes++;
    }
    for (const fact of d.facts) { corr.factsTotal++; if (c && norm(corrected).includes(norm(fact))) corr.facts++; }

    // Cohérence : problèmes placés retrouvés, faux positifs sur le document propre
    const probs = (k?.problemes ?? []).map((p) => `${p.extrait} ${p.explication} ${p.suggestion}`);
    out.coherence = d.issues.map((i) => ({ id: i.id, trouve: probs.some((p) => matches(p, i.any)) }));
    coh.found += out.coherence.filter((x) => x.trouve).length;
    coh.total += d.issues.length;
    coh.alertes += probs.length;
    if (d.clean) coh.fpClean += (k?.problemes ?? []).filter((p) => p.gravite !== "faible").length;

    // Structureur
    const sj = JSON.stringify(s ?? {});
    out.structure = d.structure.map((x) => ({ id: x.id, trouve: matches(sj, x.any) }));
    struct.found += out.structure.filter((x) => x.trouve).length;
    struct.total += d.structure.length;
    detail.documents.push(out);
  }
  scores.correcteur = Math.round(0.7 * pct(corr.fixes, corr.fixesTotal) + 0.3 * pct(corr.facts, corr.factsTotal));
  scores.coherence = Math.max(0, Math.round(pct(coh.found, coh.total) - 10 * coh.fpClean));
  scores.structureur = Math.round(pct(struct.found, struct.total));
  detail.correcteur = corr;
  detail.coherence = coh;
  detail.structureur = struct;
}

// Fiabilité (utile aux deux rôles : le relecteur donne le second avis)
{
  const res = [];
  for (const f of FIABILITE) {
    const r = await run("fiabilite", () => AGENTS.fiabilite.ai({ text: f.text }));
    res.push({ id: f.id, attendu: f.attendu, score: r?.score_global ?? null });
  }
  const ok = res.filter((r) => r.score !== null && (r.attendu === "fiable" ? r.score >= 50 : r.score < 50)).length;
  const mean = (k) => { const v = res.filter((r) => r.attendu === k && r.score !== null).map((r) => r.score); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
  const separation = Math.round(mean("fiable") - mean("douteux"));
  scores.fiabilite = Math.round(0.7 * pct(ok, res.length) + 0.3 * (Math.max(0, Math.min(60, separation)) / 60) * 100);
  detail.fiabilite = { textes: res, separation };
}

if (roles.includes("relecteur")) {
  let ok = 0, total = 0, vraiesGardees = 0, vraies = 0, faussesEcartees = 0, fausses = 0;
  detail.verification = [];
  for (const v of VERIFICATION) {
    const d = DOCUMENTS.find((x) => x.id === v.doc);
    const r = await run("verification", () => verifierAlertes({ text: d.text, knowledge: kb.search(d.text.slice(0, 1500), 4), alertes: v.alertes }));
    v.alertes.forEach((a, i) => {
      const conf = r?.verdicts[i]?.confirme;
      total++;
      if (conf === a.vrai) ok++;
      if (a.vrai) { vraies++; if (conf === true) vraiesGardees++; } else { fausses++; if (conf === false) faussesEcartees++; }
      detail.verification.push({ doc: v.doc, alerte: a.explication.slice(0, 60), attendu: a.vrai, obtenu: conf ?? null });
    });
  }
  scores.verification = Math.round(pct(ok, total));
  detail.verificationResume = { vraies_confirmees: `${vraiesGardees}/${vraies}`, fausses_ecartees: `${faussesEcartees}/${fausses}` };
}

scores.validite = Math.round(100 - pct(totals.failures, totals.calls));
if (roles.includes("producteur"))
  scores.global_producteur = Math.round(0.2 * scores.correcteur + 0.3 * scores.coherence + 0.2 * scores.structureur + 0.2 * scores.fiabilite + 0.1 * scores.validite);
if (roles.includes("relecteur"))
  scores.global_relecteur = Math.round(0.6 * scores.verification + 0.3 * scores.fiabilite + 0.1 * scores.validite);

// Libère la mémoire graphique pour le modèle suivant.
if (!url.startsWith("llamacpp+")) {
  await fetch(`${url}/api/generate`, { method: "POST", body: JSON.stringify({ model, keep_alive: 0 }) }).catch(() => {});
}

console.log(JSON.stringify({
  model, url, roles, chargement: load[0], scores,
  vitesse: {
    tokens_par_s: totals.generation_ms ? Math.round((totals.output_tokens / totals.generation_ms) * 10000) / 10 : null,
    duree_totale_s: Math.round(totals.wall_ms / 100) / 10,
    appels: totals.calls,
    echecs: totals.failures,
  },
  echecs: failures,
  detail,
}));
