// Serveur HTTP de DocAgent. Deux préfixes :
//   /api/fiches/…  les données des sessions Surfrider (SQLite), jamais de modèle d'IA → voir fiches.js
//   /api/ia/…      tout ce qui passe par un modèle :
//     POST /api/ia/analyze            { text, agents? } → flux SSE (progression des agents en direct)
//     POST /api/ia/analyze?format=md  corps texte brut  → rapport Markdown
//     POST /api/ia/surf/session       récit libre → brouillon de fiche + relances (n'enregistre rien)
//     POST /api/ia/verifier           multipart « fichier » (.txt .md .pdf .docx, 10 Mo) → même flux que analyze
//     POST /api/ia/fiabilite          { text } → Info ou intox : score, critères, incertitude
//     POST /api/ia/rapport            { du?|depuis?, au?, spots?, format? } → rapport Surfrider depuis les fiches (JSON, ou Markdown si format "md") : jeton admin
//     POST /api/ia/chat               { document, demande, historique? } → réponse + modifications avant/après (jamais appliquées)
//     GET  /api/ia/reports/:id/export?format=md|json
//     GET  /api/ia/status · GET /api/ia/knowledge?q= · POST /api/ia/reset (jeton admin)
//   /mcp                              serveur MCP HTTP (jeton bearer) → voir mcp-http.js
// Les écrans texte de curl (terminal.js) passent avant tout. La page de démo est sous /docagent ;
// un navigateur sur / y est renvoyé (302) tant que le site Next ne prend pas la racine.
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runPipeline, DEFAULT_AGENTS, ROLES } from "./orchestrator.js";
import { lireDocument, DocumentRefuse } from "./documents.js";
import { toJSON, toMarkdown } from "./export.js";
import { aiStatus, installedModels, resetAI, warmUp, startHealthMonitor, probeAll, withMetrics, AIUnavailable } from "./llm.js";
import { KnowledgeBase } from "./rag.js";
import { remplirFiche, SurfSessionInput } from "./surf.js";
import { guard, limitsFromEnv, requireAdmin, publicStatus, publicReport, publicEvent, publicFiche, publicModels, isPublic, trustProxy, corsOrigin } from "./guard.js";
import { openDb } from "./db.js";
import { fichesRouter, chargerSessionsDemo } from "./fiches.js";
import { terminalRouter, estTerminal, horsTerminal, site } from "./terminal.js";
import { demarrerConditions } from "./meteo.js";
import { mcpHandler } from "./mcp-http.js";
import { AgentInput, agirSurLeSite, reponseSansModele } from "./agent-site.js";
import { genererRapport, rapportMarkdown } from "./rapport.js";
import { chatDocument, ChatInput } from "./assistant.js";
import { z } from "zod";
import { erreurs } from "./fiches.js";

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
// Fiches de démonstration (lot seed) : DOCAGENT_DEMO=0 les coupe, DOCAGENT_DEMO_FILE change le fichier.
if (process.env.DOCAGENT_DEMO !== "0") {
  const demo = chargerSessionsDemo(db, process.env.DOCAGENT_DEMO_FILE || path.join(root, "seed", "sessions-demo.json"));
  if (demo.inserees && process.env.DOCAGENT_QUIET !== "1") console.log(`Fiches de démo : ${demo.inserees} ajoutée(s)`);
}

export const app = express();
// Derrière NPM : l'IP du visiteur vient de X-Forwarded-For. « 1 » (un seul proxy) doit arriver en nombre.
app.set("trust proxy", trustProxy());
app.disable("x-powered-by");
app.use((req, res, next) => {
  // CORS : rien en production (même origine via NPM), localhost:3000 seulement en développement.
  const origin = corsOrigin(req.get("origin"));
  if (origin) res.set({ "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Content-Type, X-Appareil, X-DocAgent-Admin", "Access-Control-Expose-Headers": "X-Rapport-Id, Retry-After" });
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
const enregistrer = guard(limits.fiches); // DOCAGENT_RATE_FICHES : un seul compteur pour curl, /api/fiches et le MCP
const limiteAnalyse = guard(limits.analyze); // analyses (texte, fichier web, curl /verifier) : un seul compteur
// Les autres usages des modèles ont chacun leur compteur de débit (une analyse ne consomme pas le quota
// de /verifier), mais les mêmes places sur les GPU (DOCAGENT_MAX_PER_IP, DOCAGENT_MAX_ANALYSES) que l'analyse.
const surGpu = (name) => guard({ ...limits.analyze, name, slots: limiteAnalyse.slots });
const fiabiliser = surGpu("vérification de fiabilité");
const rapporter = surGpu("rapport");
const discuter = surGpu("assistant");
const remplir = guard(limits.surf); // récit → fiche (web et MCP)
// Assistant du site (bulle) : son propre débit et ses propres places ; ses outils réservent ensuite les leurs
// (fiche, fiabilité), comme les appels MCP.
const agir = guard(limits.agent);
/** Pipeline pour curl /verifier : même chemin que /api/ia/analyze, rapport public gardé pour l'export. */
const analyser = async (texte, { onEvent, signal } = {}) => {
  const report = publicReport(await runPipeline(texte, { kb, signal, onEvent: (e) => onEvent?.(publicEvent(e)) }));
  keepReport(report);
  return report;
};
app.use(terminalRouter(db, { limiteGenerale, enregistrer, limiteAnalyse, analyser })); // AVANT la page de démo
app.get("/", (req, res) => res.redirect(302, "/docagent/"));
app.use("/docagent", express.static(path.join(root, "public"), { cacheControl: false }));

// MCP HTTP : jeton bearer, puis la même limite générale que l'API (curl et /mcp sont hors de /api).
app.all("/mcp", limiteGenerale, mcpHandler({ db, kb, limites: { enregistrer, surf: remplir, fiabilite: fiabiliser } }));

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
//   Corps validé par SurfSessionInput (zod strict) : aujourdhui = vraie date, fichePrecedente partielle et
//   bornée (4 ko de JSON), placée dans <fiche_precedente>, sans ses symptômes, dans le prompt.
app.post("/api/ia/surf/session", remplir, async (req, res) => {
  const corps = typeof req.body === "string" ? { text: req.body } : req.body && typeof req.body === "object" ? req.body : {};
  if (typeof corps.text !== "string" || !corps.text.trim()) return res.status(400).json({ error: "Champ « text » vide." });
  if (corps.text.length > 5000) return res.status(413).json({ error: "Récit trop long (max 5000 caractères)." });
  const v = SurfSessionInput.safeParse(corps);
  if (!v.success) return res.status(400).json({ error: "Demande invalide.", details: erreurs(v.error) });
  // Les spots connus vont au modèle : un récit en arabe ou en anglais retrouve le nom officiel du spot.
  const spots = db.listSpots().map(({ nom, ville }) => ({ nom, ville }));
  res.json(publicFiche(await remplirFiche({ ...v.data, spots, signal: annulable(res) })));
});

/** Annule les appels aux modèles si le client part avant la fin. */
const annulable = (res) => {
  const ctrl = new AbortController();
  res.on("close", () => { if (!res.writableFinished) ctrl.abort(); });
  return ctrl.signal;
};

// Info ou intox : score multicritère, incertitude (écart entre 2 modèles), explication.
app.post("/api/ia/fiabilite", fiabiliser, async (req, res) => {
  const text = typeof req.body === "string" ? req.body : req.body?.text;
  if (!text || !text.trim()) return res.status(400).json({ error: "Champ « text » vide." });
  if (text.length > 5000) return res.status(413).json({ error: "Texte trop long (max 5000 caractères)." });
  const report = publicReport(await runPipeline(text, { agents: ["fiabilite"], signal: annulable(res) }));
  keepReport(report);
  res.json({ id: report.id, fiabilite: report.results.fiabilite, run: report.runs.fiabilite, frugalite: report.frugalite });
});

// Rapport Surfrider : chiffres calculés sur les fiches vérifiées, rédaction par le modèle (ou par gabarit).
// « depuis » : synonyme de « du » (mois AAAA-MM accepté), envoyé par le tableau de bord /admin du front.
// « format: "md" » : la réponse est le Markdown de CE rapport (gardé aussi pour /api/ia/reports/:id/export).
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date au format AAAA-MM-JJ");
const RapportInput = z.object({
  du: DATE.optional(),
  depuis: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/, "mois AAAA-MM ou date AAAA-MM-JJ")
    .transform((d) => (d.length === 7 ? `${d}-01` : d)).optional(), // <input type="month"> : 1er du mois
  au: DATE.optional(),
  spots: z.array(z.string().max(80)).max(50).optional(),
  format: z.enum(["json", "md"]).optional(),
}).strict()
  .refine((r) => !(r.du && r.depuis) || r.du === r.depuis, { message: "« du » et « depuis » se contredisent", path: ["depuis"] })
  .transform(({ depuis, du, ...r }) => ({ ...r, du: du ?? depuis }))
  .refine((r) => !(r.du && r.au) || r.du <= r.au, { message: "« du » doit précéder « au »", path: ["au"] });

app.post("/api/ia/rapport", requireAdmin, rapporter, async (req, res) => {
  const v = RapportInput.safeParse(req.body && typeof req.body === "object" ? req.body : {});
  if (!v.success) return res.status(400).json({ error: "Demande invalide.", details: erreurs(v.error) });
  const inconnus = (v.data.spots ?? []).filter((id) => !db.spotExiste(id));
  if (inconnus.length) return res.status(400).json({ error: "Spot inconnu.", details: inconnus });
  const { format, ...filtres } = v.data;
  const rapport = publicFiche(await genererRapport(db, { ...filtres, signal: annulable(res) }));
  keepReport(rapport); // l'export reprend CE rapport, sans le régénérer
  if (format === "md") return res.set("X-Rapport-Id", rapport.id).type("text/markdown; charset=utf-8").send(rapportMarkdown(rapport));
  res.json(rapport);
});

// Assistant : réponse + modifications proposées (avant/après), jamais appliquées par le serveur.
app.post("/api/ia/chat", discuter, async (req, res) => {
  const v = ChatInput.safeParse(req.body);
  if (!v.success) return res.status(400).json({ error: "Demande invalide.", details: erreurs(v.error) });
  res.json(publicFiche(await chatDocument({ ...v.data, signal: annulable(res) })));
});

// Assistant du site : demande en langage naturel → outils du serveur MCP (lecture, préparation) → réponse
// et cartes (fiche à envoyer, liens). N'enregistre rien : l'envoi d'une fiche reste un clic de l'utilisateur.
app.post("/api/ia/agent", agir, async (req, res) => {
  const v = AgentInput.safeParse(req.body);
  if (!v.success) return res.status(400).json({ error: "Demande invalide.", details: erreurs(v.error) });
  const signal = annulable(res);
  try {
    const { result } = await withMetrics("assistant", () => agirSurLeSite({
      db, kb, ip: req.ip, siteUrl: site(req), signal, entree: v.data,
      limites: { enregistrer, surf: remplir, fiabilite: fiabiliser },
    }), signal);
    res.json(publicFiche(result));
  } catch (e) {
    if (!(e instanceof AIUnavailable)) throw e;
    res.json(reponseSansModele(v.data.langue, e.message));
  }
});

app.get("/api/ia/reports/:id/export", (req, res) => {
  const r = reports.get(req.params.id);
  if (!r) return res.status(404).json({ error: "Rapport introuvable." });
  const md = req.query.format === "md";
  if (r.type === "rapport") {
    res.attachment(`rapport-surfrider-${r.date_locale}.${md ? "md" : "json"}`);
    return res.type(md ? "text/markdown; charset=utf-8" : "application/json").send(md ? rapportMarkdown(r) : JSON.stringify(r, null, 2));
  }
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
