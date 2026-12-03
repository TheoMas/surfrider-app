// Orchestrateur : enchaîne les agents, en parallèle quand c'est possible.
//
//   Analyste ──┬─► Correcteur ──► Synthèse            (relecteur : meilleur français)
//              ├─► Cohérence (+ RAG) ─► vérifiée par le 2e modèle
//              ├─► Structureur
//              └─► Fiabilité : 2 avis indépendants ─► moyenne + incertitude
//
// Chaque agent tente l'IA puis bascule sur son heuristique si l'IA est indisponible :
// le service continue toujours de répondre (exigence du défi « Copilote Responsable »).
import crypto from "node:crypto";
import { AGENTS, readability } from "./agents.js";
import { aiStatus, withMetrics, privacySummary, Cancelled } from "./llm.js";

/** Agents qui n'utilisent pas ctx.analysis. */
const SANS_ANALYSTE = new Set(["fiabilite"]);

export const DEFAULT_AGENTS = ["analyste", "correcteur", "coherence", "structureur", "fiabilite", "synthese"];

/**
 * @param {string} text
 * @param {{ agents?: string[], kb?: import("./rag.js").KnowledgeBase, onEvent?: (e: object) => void, signal?: AbortSignal }} opts
 *   signal : annule l'analyse (client déconnecté) ; les appels en cours aux modèles sont interrompus.
 */
export async function runPipeline(text, { agents = DEFAULT_AGENTS, kb, onEvent = () => {}, signal } = {}) {
  const wanted = new Set(agents);
  // Presque tous les agents s'appuient sur l'analyse du document. La fiabilité seule (Info ou intox) non :
  // l'appeler quand même coûterait un appel au modèle de plus à chaque vérification (frugalité).
  if (!wanted.size || ![...wanted].every((a) => SANS_ANALYSTE.has(a))) wanted.add("analyste");
  const report = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    input: text,
    ai: aiStatus(),
    stats: { caracteres: text.length, mots: text.split(/\s+/).filter(Boolean).length, lisibilite_avant: readability(text) },
    results: {},
    runs: {},
  };
  const ctx = { text };

  async function run(id) {
    if (!wanted.has(id) || signal?.aborted) return;
    const agent = AGENTS[id];
    const t0 = Date.now();
    onEvent({ type: "agent_start", agent: id, label: agent.label });
    let result, mode, reason = null, metrics = null;
    try {
      ({ result, metrics } = await withMetrics(id, () => agent.ai(ctx), signal));
      mode = "ia";
    } catch (e) {
      result = agent.fallback(ctx);
      mode = e instanceof Cancelled ? "annulé" : "dégradé";
      reason = e.message;
    }
    report.results[id] = result;
    report.runs[id] = {
      mode, reason, ms: Date.now() - t0,
      ...(metrics && {
        tokens: metrics.output_tokens,
        prompt_tokens: metrics.prompt_tokens,
        tokens_per_s: metrics.generation_ms ? Math.round((metrics.output_tokens / metrics.generation_ms) * 10000) / 10 : null,
        served_by: metrics.served_by,
        hosts: metrics.hosts,
      }),
    };
    onEvent({ type: "agent_done", agent: id, label: agent.label, ...report.runs[id], result });
    return result;
  }

  if (wanted.has("analyste")) ctx.analysis = (await run("analyste")) ?? AGENTS.analyste.fallback(ctx);
  if (wanted.has("coherence") && kb) {
    ctx.knowledge = kb.search(`${ctx.analysis.titre} ${ctx.analysis.sujet} ${text.slice(0, 2000)}`, 4);
    report.knowledge = ctx.knowledge;
  }

  await Promise.all([
    (async () => {
      const c = await run("correcteur");
      if (c) {
        ctx.corrected = c.texte_corrige;
        report.stats.lisibilite_apres = readability(c.texte_corrige);
      }
      await run("synthese");
    })(),
    run("coherence"),
    run("structureur"),
    run("fiabilite"),
  ]);

  report.ai = aiStatus();
  const runs = Object.values(report.runs);
  report.frugalite = {
    tokens_generes: runs.reduce((s, r) => s + (r.tokens ?? 0), 0),
    tokens_lus: runs.reduce((s, r) => s + (r.prompt_tokens ?? 0), 0),
    duree_totale_ms: Date.now() - Date.parse(report.createdAt),
    serveurs: [...new Set(runs.flatMap((r) => r.served_by ?? []))],
  };
  const privacy = privacySummary([...new Set(runs.flatMap((r) => r.hosts ?? []))]);
  report.frugalite.confidentialite = privacy.niveau;
  report.frugalite.donnees_envoyees_hors_machine = privacy.texte;
  onEvent({ type: "done", report });
  return report;
}
