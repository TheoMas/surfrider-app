// Serveur HTTP de DocAgent. Deux préfixes :
//   /api/fiches/…  les données des sessions Surfrider (SQLite), jamais de modèle d'IA → voir fiches.js
//   /api/ia/…      tout ce qui passe par un modèle :
//     POST /api/ia/analyze            { text, agents? } → flux SSE (progression des agents en direct)
//     POST /api/ia/analyze?format=md  corps texte brut  → rapport Markdown
//     POST /api/ia/surf/session       récit libre → brouillon de fiche + relances (n'enregistre rien)
//     POST /api/ia/verifier           multipart « fichier » (.txt .md .pdf .docx, 10 Mo) → même flux que analyze
//     GET  /api/ia/reports/:id/export?format=md|json
//     GET  /api/ia/status · GET /api/ia/knowledge?q= · POST /api/ia/reset (jeton admin)
// Les écrans texte de curl (terminal.js) passent avant tout. La page de démo est sous /docagent ;
// un navigateur sur / y est renvoyé (302) tant que le site Next ne prend pas la racine.
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runPipeline, DEFAULT_AGENTS, ROLES } from "./orchestrator.js";
import { lireDocument, DocumentRefuse } from "./documents.js";
import { toJSON, toMarkdown } from "./export.js";
import { aiStatus, installedModels, resetAI, warmUp, startHealthMonitor, probeAll } from "./llm.js";
import { KnowledgeBase } from "./rag.js";
import { remplirFiche } from "./surf.js";
import { guard, limitsFromEnv, requireAdmin, publicStatus, publicReport, publicEvent, publicFiche, publicModels, isPublic, trustProxy, corsOrigin } from "./guard.js";
import { openDb } from "./db.js";
import { fichesRouter } from "./fiches.js";
import { terminalRouter, estTerminal, horsTerminal } from "./terminal.js";
import { demarrerConditions } from "./meteo.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const kb = KnowledgeBase.fromDir(path.join(root, "knowledge"));
const reports = new Map(); // en mémoire : suffisant pour la nuit (les plus anciens sont oubliés)
const MAX_REPORTS = 200;
const keepReport = (r) => {
  reports.set(r.id, r);
  while (reports.size > MAX_REPORTS) reports.delete(reports.keys().next().value);
};
const MAX_CHARS = 60_000;
const limits = limitsFromEnv();
export const db = openDb();

export const app = express();
// Derrière NPM : l'IP du visiteur vient de X-Forwarded-For. « 1 » (un seul proxy) doit arriver en nombre.
app.set("trust proxy", trustProxy());
app.disable("x-powered-by");
app.use((req, res, next) => {
  // CORS : rien en production (même origine via NPM), localhost:3000 seulement en développement.
  const origin = corsOrigin(req.get("origin"));
  if (origin) res.set({ "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Content-Type, X-Appareil" });
  // Sur toutes les réponses, web comme curl : la même adresse sert du texte ou du HTML selon le User-Agent,
  // aucun cache (navigateur, NPM) ne doit servir l'un à la place de l'autre.
  res.vary("User-Agent");
  if (origin) res.vary("Origin");
  res.set({ "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" });
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: "256kb" }));
app.use(express.text({ limit: "256kb", type: ["text/plain", "application/x-www-form-urlencoded"] }));
const limiteGenerale = guard(limits.light); // garde-fou général contre les rafales (API et écrans curl)
const enregistrer = guard(limits.fiches); // DOCAGENT_RATE_FICHES : un seul compteur pour curl et /api/fiches
const limiteAnalyse = guard(limits.analyze); // analyses (texte, fichier web, curl /verifier) : un seul compteur
/** Pipeline pour curl /verifier : même chemin que /api/ia/analyze, rapport public gardé pour l'export. */
const analyser = async (texte, { onEvent, signal } = {}) => {
  const report = publicReport(await runPipeline(texte, { kb, signal, onEvent: (e) => onEvent?.(publicEvent(e)) }));
  keepReport(report);
  return report;
};
app.use(terminalRouter(db, { limiteGenerale, enregistrer, limiteAnalyse, analyser })); // AVANT la page de démo
app.get("/", (req, res) => res.redirect(302, "/docagent/"));
app.use("/docagent", express.static(path.join(root, "public"), { cacheControl: false }));

app.use("/api", limiteGenerale);
app.use("/api/fiches", fichesRouter(db, limits, { enregistrer }));

app.get("/api/ia/status", async (req, res) =>
  res.json({ ai: publicStatus(aiStatus()), installedModels: publicModels(await installedModels()), agents: DEFAULT_AGENTS, roles: ROLES, knowledgeChunks: kb.chunks.length })
);

// Après avoir lancé Ollama ou téléchargé le modèle : réessayer sans redémarrer le serveur.
app.post("/api/ia/reset", requireAdmin, async (req, res) => {
  resetAI();
  await probeAll();
  res.json(publicStatus(aiStatus()));
});

// Une erreur imprévue ne doit jamais faire tomber le serveur pendant la démo.
process.on("unhandledRejection", (e) => console.error("[docagent] promesse rejetée non gérée :", e));
process.on("uncaughtException", (e) => console.error("[docagent] exception non gérée :", e));

app.get("/api/ia/knowledge", (req, res) => res.json(kb.search(String(req.query.q || ""), 5)));

app.post("/api/ia/analyze", limiteAnalyse, (req, res) => {
  const text = typeof req.body === "string" ? req.body : req.body?.text;
  if (!text || !text.trim()) return res.status(400).json({ error: "Champ « text » vide." });
  if (text.length > MAX_CHARS) return res.status(413).json({ error: `Document trop long (max ${MAX_CHARS} caractères).` });
  const agents = Array.isArray(req.body?.agents) ? req.body.agents.filter((a) => DEFAULT_AGENTS.includes(a)) : DEFAULT_AGENTS;
  return repondreAnalyse(req, res, text, { agents });
});

// Document .txt, .md, .pdf ou .docx (glisser-déposer du site) : texte extrait en mémoire, puis le même
// pipeline et la même réponse que /analyze. Le premier événement du flux donne le texte extrait.
app.post("/api/ia/verifier", limiteAnalyse, async (req, res) => {
  let doc;
  try {
    doc = await lireDocument(req, { maxCaracteres: MAX_CHARS });
  } catch (e) {
    if (!(e instanceof DocumentRefuse)) throw e;
    return res.status(e.status).json({ error: e.message });
  }
  return repondreAnalyse(req, res, doc.texte, { agents: DEFAULT_AGENTS, document: doc });
});

/** Réponse d'analyse commune : rapport Markdown ou JSON (?format=), sinon flux SSE de la progression. */
async function repondreAnalyse(req, res, text, { agents, document }) {
  const infoDoc = document && { nom: document.nom, format: document.format, caracteres: document.caracteres, tronque: document.tronque };
  // Si le client part avant la fin, on interrompt les appels aux modèles (GPU libéré pour les autres).
  const ctrl = new AbortController();
  res.on("close", () => { if (!res.writableFinished) ctrl.abort(); });

  if (req.query.format === "md" || req.query.format === "json") {
    const report = { ...publicReport(await runPipeline(text, { agents, kb, signal: ctrl.signal })), ...(infoDoc && { document: infoDoc }) };
    keepReport(report);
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
    keepReport(publicReport(report));
  } catch (e) {
    send({ type: "error", message: e.message });
  }
  res.end();
}

// Sujet Surfrider : récit libre d'une session → fiche structurée + questions de relance.
//   POST /api/ia/surf/session { text, aujourdhui?, fichePrecedente? } — n'enregistre rien : le front affiche,
//   l'utilisateur valide, puis POST /api/fiches/sessions.
app.post("/api/ia/surf/session", guard(limits.surf), async (req, res) => {
  const text = typeof req.body === "string" ? req.body : req.body?.text;
  if (!text || !text.trim()) return res.status(400).json({ error: "Champ « text » vide." });
  if (text.length > 5000) return res.status(413).json({ error: "Récit trop long (max 5000 caractères)." });
  const ctrl = new AbortController();
  res.on("close", () => { if (!res.writableFinished) ctrl.abort(); });
  const fichePrecedente = req.body?.fichePrecedente && typeof req.body.fichePrecedente === "object" ? req.body.fichePrecedente : undefined;
  res.json(publicFiche(await remplirFiche({ text, aujourdhui: req.body?.aujourdhui, fichePrecedente, signal: ctrl.signal })));
});

app.get("/api/ia/reports/:id/export", (req, res) => {
  const r = reports.get(req.params.id);
  if (!r) return res.status(404).json({ error: "Rapport introuvable." });
  const md = req.query.format === "md";
  res.attachment(`docagent-${r.id.slice(0, 8)}.${md ? "md" : "json"}`);
  res.type(md ? "text/markdown; charset=utf-8" : "application/json").send(md ? toMarkdown(r) : toJSON(r));
});

app.use("/api", (req, res) => res.status(404).json({ error: "Route inconnue." }));

// Erreurs express (JSON invalide, corps trop gros…) : réponse propre, jamais de pile d'appels.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error("[docagent]", err);
  if (estTerminal(req) && !horsTerminal(req.path))
    return res.status(status).type("text/plain; charset=utf-8").send(`\n  ${status === 413 ? "Envoi trop volumineux." : status < 500 ? "Requête invalide (corps illisible ?). Voir /aide." : "Erreur interne."}\n\n`);
  res.status(status).json({ error: status === 413 ? "Envoi trop volumineux." : status < 500 ? "Requête invalide." : "Erreur interne." });
});

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) start();

function start() {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || "0.0.0.0"; // dans le container : 0.0.0.0 (NPM et Next le joignent par son nom)
  app.listen(port, host, () => {
    const ai = aiStatus();
    console.log(`DocAgent sur http://${host === "0.0.0.0" ? "localhost" : host}:${port}${isPublic() ? " (mode public : limites actives, adresses masquées)" : ""}`);
    for (const e of ai.endpoints) {
      const agents = Object.entries(ai.routes).filter(([, n]) => n === e.name).map(([a]) => a);
      console.log(`LLM « ${e.name} » : ${e.url} · ${e.model} · ${e.zone} → ${agents.join(", ") || "secours"}`);
    }
    console.log(`Vérification croisée : ${ai.crossCheck ? "active" : "inactive (il faut 2 modèles différents)"}`);
    warmUp().then((lines) => {
      lines.forEach((l) => console.log(`Préchargement : ${l}`));
      startHealthMonitor();
    });
    if (!ai.available) console.log(`  (désactivé : ${ai.reason})`);
    console.log(`Base de connaissances : ${kb.chunks.length} passages`);
    demarrerConditions(db); // Open-Meteo toutes les 30 min → conditions_cache (DOCAGENT_METEO=0 pour couper)
  });
}
