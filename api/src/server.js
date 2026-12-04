// Serveur HTTP de l'API Surfrider (surf-api) : montage seul, chaque domaine apporte ses routes.
//   écrans texte de curl          terminal/terminal.js (avant tout le reste)
//   /docagent                     page HTML de démo de DocAgent (public/)
//   /mcp                          serveur MCP HTTP (jeton bearer) → mcp/mcp-http.js
//   /api/fiches/…                 données des sessions (SQLite), jamais de modèle → fiches/fiches.js
//   /api/ia/…                     tout ce qui passe par un modèle :
//     /analyze /verifier /reports/:id/export /knowledge   DocAgent → documents/routes.js
//     /fiabilite (Info ou intox), /chat (assistant), /status, /reset   → documents/routes.js
//     /surf/session                récit → brouillon de fiche → surf/routes.js
//     /rapport                     rapport Surfrider → fiches/routes.js
// Un navigateur sur / est renvoyé (302) vers /docagent/ tant que le site Next ne prend pas la racine.
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aiStatus, warmUp, startHealthMonitor } from "./commun/llm.js";
import { guard, limitsFromEnv, isPublic, trustProxy, entetesCommunes } from "./commun/guard.js";
import { openDb } from "./commun/db.js";
import { KnowledgeBase } from "./documents/rag.js";
import { documentsRouter, fiabiliteRouter, assistantRouter, statutRouter, creerAnalyseur } from "./documents/routes.js";
import { fichesRouter, rapportRouter } from "./fiches/routes.js";
import { chargerSessionsDemo } from "./fiches/fiches.js";
import { surfRouter } from "./surf/routes.js";
import { demarrerConditions } from "./surf/meteo.js";
import { terminalRouter, estTerminal, horsTerminal } from "./terminal/terminal.js";
import { mcpHandler } from "./mcp/mcp-http.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const kb = KnowledgeBase.fromDir(path.join(root, "knowledge"));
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
app.use(entetesCommunes);
app.use(express.json({ limit: "256kb" }));
app.use(express.text({ limit: "256kb", type: ["text/plain", "application/x-www-form-urlencoded"] }));

// ── Limites partagées entre les domaines ──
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

// ── Montage ──
app.use(terminalRouter(db, { limiteGenerale, enregistrer, limiteAnalyse, analyser: creerAnalyseur(kb) })); // AVANT la page de démo
app.get("/", (req, res) => res.redirect(302, "/docagent/"));
app.use("/docagent", express.static(path.join(root, "public"), { cacheControl: false }));

// MCP HTTP : jeton bearer, puis la même limite générale que l'API (curl et /mcp sont hors de /api).
app.all("/mcp", limiteGenerale, mcpHandler({ db, kb, limites: { enregistrer, surf: remplir, fiabilite: fiabiliser } }));

app.use("/api", limiteGenerale);
app.use("/api/fiches", fichesRouter(db, limits, { enregistrer }));
app.use("/api/ia", statutRouter({ kb }));
app.use("/api/ia", documentsRouter({ kb, limiteAnalyse }));
app.use("/api/ia", surfRouter({ db, limite: remplir }));
app.use("/api/ia", fiabiliteRouter({ limite: fiabiliser }));
app.use("/api/ia", rapportRouter({ db, limite: rapporter }));
app.use("/api/ia", assistantRouter({ limite: discuter }));
app.use("/api", (req, res) => res.status(404).json({ error: "Route inconnue." }));

// Une erreur imprévue ne doit jamais faire tomber le serveur pendant la démo.
process.on("unhandledRejection", (e) => console.error("[docagent] promesse rejetée non gérée :", e));
process.on("uncaughtException", (e) => console.error("[docagent] exception non gérée :", e));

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
