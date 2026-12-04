// Routes de DocAgent (vérification de documents par agents d'IA), montées sous /api/ia par server.js.
// Toutes réservées à l'équipe (rôle equipe ou admin, garde par route : un garde sur le routeur entier
// bloquerait aussi /fiabilite, /chat… qui passent par le même préfixe /api/ia) :
//   POST /analyze            { text, agents? } → flux SSE (progression des agents en direct)
//   POST /analyze?format=md  corps texte brut  → rapport Markdown (?format=json : JSON)
//   POST /verifier           multipart « fichier » (.txt .md .pdf .docx, 10 Mo) → même flux que analyze
//   GET  /reports/:id/export?format=md|json   (analyses, Info ou intox, rapports Surfrider)
//   GET  /knowledge?q=       recherche dans la base de connaissances
// Et les autres usages des agents, chacun dans son routeur (gardes différentes) :
//   POST /fiabilite          { text } → Info ou intox : score, critères, incertitude
//   POST /chat               { document, demande, historique? } → réponse + modifications avant/après (jamais appliquées)
//   GET  /status (public) · POST /reset (rôle admin)
import express from "express";
import { runPipeline, DEFAULT_AGENTS, ROLES } from "./orchestrator.js";
import { lireDocument, DocumentRefuse } from "./documents.js";
import { toJSON, toMarkdown } from "./export.js";
import { chatDocument, ChatInput } from "./assistant.js";
import { garderRapport, lireRapport } from "./rapports.js";
import { rapportMarkdown } from "../fiches/rapport.js";
import { aiStatus, installedModels, resetAI, probeAll } from "../commun/llm.js";
import { exigerRole, publicStatus, publicReport, publicEvent, publicFiche, publicModels, annulable } from "../commun/guard.js";
import { erreurs } from "../fiches/fiches.js";

export const MAX_CHARS = 60_000;

/** Pipeline pour curl /verifier : même chemin que /api/ia/analyze, rapport public gardé pour l'export. */
export const creerAnalyseur = (kb) => async (texte, { onEvent, signal } = {}) => {
  const report = publicReport(await runPipeline(texte, { kb, signal, onEvent: (e) => onEvent?.(publicEvent(e)) }));
  garderRapport(report);
  return report;
};

/** Vérification de documents : analyse (texte ou fichier), export des rapports, base de connaissances. */
export function documentsRouter({ kb, limiteAnalyse }) {
  const r = express.Router();
  const equipe = exigerRole("equipe"); // avant la limite : un refus ne consomme pas le quota d'analyses

  r.get("/knowledge", equipe, (req, res) => res.json(kb.search(String(req.query.q || ""), 5)));

  r.post("/analyze", equipe, limiteAnalyse, (req, res) => {
    const text = typeof req.body === "string" ? req.body : req.body?.text;
    if (!text || !text.trim()) return res.status(400).json({ error: "Champ « text » vide." });
    if (text.length > MAX_CHARS) return res.status(413).json({ error: `Document trop long (max ${MAX_CHARS} caractères).` });
    const agents = Array.isArray(req.body?.agents) ? req.body.agents.filter((a) => DEFAULT_AGENTS.includes(a)) : DEFAULT_AGENTS;
    return repondreAnalyse(req, res, text, { agents, kb });
  });

  // Document .txt, .md, .pdf ou .docx (glisser-déposer du site) : texte extrait en mémoire, puis le même
  // pipeline et la même réponse que /analyze. Le premier événement du flux donne le texte extrait.
  r.post("/verifier", equipe, limiteAnalyse, async (req, res) => {
    let doc;
    try {
      doc = await lireDocument(req, { maxCaracteres: MAX_CHARS });
    } catch (e) {
      if (!(e instanceof DocumentRefuse)) throw e;
      return res.status(e.status).json({ error: e.message });
    }
    return repondreAnalyse(req, res, doc.texte, { agents: DEFAULT_AGENTS, kb, document: doc });
  });

  r.get("/reports/:id/export", equipe, (req, res) => {
    const rapport = lireRapport(req.params.id);
    if (!rapport) return res.status(404).json({ error: "Rapport introuvable." });
    const md = req.query.format === "md";
    if (rapport.type === "rapport") {
      res.attachment(`rapport-surfrider-${rapport.date_locale}.${md ? "md" : "json"}`);
      return res.type(md ? "text/markdown; charset=utf-8" : "application/json").send(md ? rapportMarkdown(rapport) : JSON.stringify(rapport, null, 2));
    }
    res.attachment(`docagent-${rapport.id.slice(0, 8)}.${md ? "md" : "json"}`);
    res.type(md ? "text/markdown; charset=utf-8" : "application/json").send(md ? toMarkdown(rapport) : toJSON(rapport));
  });

  return r;
}

/** Réponse d'analyse commune : rapport Markdown ou JSON (?format=), sinon flux SSE de la progression. */
async function repondreAnalyse(req, res, text, { agents, kb, document }) {
  const infoDoc = document && { nom: document.nom, format: document.format, caracteres: document.caracteres, tronque: document.tronque };
  // Si le client part avant la fin, on interrompt les appels aux modèles (GPU libéré pour les autres).
  const ctrl = new AbortController();
  res.on("close", () => { if (!res.writableFinished) ctrl.abort(); });

  if (req.query.format === "md" || req.query.format === "json") {
    const report = { ...publicReport(await runPipeline(text, { agents, kb, signal: ctrl.signal })), ...(infoDoc && { document: infoDoc }) };
    garderRapport(report);
    return req.query.format === "md"
      ? res.type("text/plain; charset=utf-8").send(toMarkdown(report))
      : res.json(report);
  }

  // X-Accel-Buffering : sans ça, nginx retient le flux et la progression n'arrive qu'à la fin.
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.flushHeaders();
  const send = (e) => { if (!res.writableEnded && !res.destroyed) res.write(`data: ${JSON.stringify(publicEvent(e))}\n\n`); };
  if (infoDoc) send({ type: "document", ...infoDoc, texte: text });
  try {
    const report = await runPipeline(text, { agents, kb, onEvent: send, signal: ctrl.signal });
    garderRapport(publicReport(report));
  } catch (e) {
    send({ type: "error", message: e.message });
  }
  res.end();
}

/** Info ou intox : score multicritère, incertitude (écart entre 2 modèles), explication. */
export function fiabiliteRouter({ limite }) {
  const r = express.Router();
  r.post("/fiabilite", limite, async (req, res) => {
    const text = typeof req.body === "string" ? req.body : req.body?.text;
    if (!text || !text.trim()) return res.status(400).json({ error: "Champ « text » vide." });
    if (text.length > 5000) return res.status(413).json({ error: "Texte trop long (max 5000 caractères)." });
    const report = publicReport(await runPipeline(text, { agents: ["fiabilite"], signal: annulable(res) }));
    garderRapport(report);
    res.json({ id: report.id, fiabilite: report.results.fiabilite, run: report.runs.fiabilite, frugalite: report.frugalite });
  });
  return r;
}

/** Assistant : réponse + modifications proposées (avant/après), jamais appliquées par le serveur. */
export function assistantRouter({ limite }) {
  const r = express.Router();
  r.post("/chat", limite, async (req, res) => {
    const v = ChatInput.safeParse(req.body);
    if (!v.success) return res.status(400).json({ error: "Demande invalide.", details: erreurs(v.error) });
    res.json(publicFiche(await chatDocument({ ...v.data, signal: annulable(res) })));
  });
  return r;
}

/** État des modèles et des agents ; /reset : réessayer après avoir lancé un modèle, sans redémarrer. */
export function statutRouter({ kb }) {
  const r = express.Router();
  r.get("/status", async (req, res) =>
    res.json({ ai: publicStatus(aiStatus()), installedModels: publicModels(await installedModels()), agents: DEFAULT_AGENTS, roles: ROLES, knowledgeChunks: kb.chunks.length })
  );
  r.post("/reset", exigerRole("admin"), async (req, res) => {
    resetAI();
    await probeAll();
    res.json(publicStatus(aiStatus()));
  });
  return r;
}
