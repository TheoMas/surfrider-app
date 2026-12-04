// Serveur MCP (défi « IA qu'à demander 🙋 ») : expose les agents de DocAgent
// comme outils utilisables par Claude, Cursor, etc. Transport stdio.
// Attention : en stdio, stdout est réservé au protocole → jamais de console.log ici.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { runPipeline } from "../documents/orchestrator.js";
import { toMarkdown } from "../documents/export.js";
import { KnowledgeBase } from "../documents/rag.js";
import { startHealthMonitor } from "../commun/llm.js";
import { remplirFiche } from "../surf/surf.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const kb = KnowledgeBase.fromDir(path.join(root, "knowledge"));
const server = new McpServer({ name: "docagent", version: "1.0.0" });

const text = (t) => ({ content: [{ type: "text", text: t }] });
const json = (o) => text(JSON.stringify(o, null, 2));

server.registerTool(
  "analyser_document",
  {
    title: "Analyser un document",
    description: "Lance tous les agents DocAgent (analyse, correction, cohérence, structuration, fiabilité, synthèse) et renvoie un rapport Markdown.",
    inputSchema: { texte: z.string().describe("Contenu du document") },
  },
  async ({ texte }) => text(toMarkdown(await runPipeline(texte, { kb })))
);

server.registerTool(
  "corriger_texte",
  {
    title: "Corriger un texte",
    description: "Corrige l'orthographe, la grammaire et simplifie le texte. Renvoie le texte corrigé et la liste des modifications.",
    inputSchema: { texte: z.string() },
  },
  async ({ texte }) => json((await runPipeline(texte, { agents: ["correcteur"] })).results.correcteur)
);

server.registerTool(
  "verifier_fiabilite",
  {
    title: "Info ou intox ?",
    description: "Estime la fiabilité d'une information avec un score multicritère explicable (sources, précision, neutralité, nuance, cohérence).",
    inputSchema: { texte: z.string() },
  },
  async ({ texte }) => json((await runPipeline(texte, { agents: ["fiabilite"] })).results.fiabilite)
);

server.registerTool(
  "extraire_donnees",
  {
    title: "Extraire des données structurées",
    description: "Transforme un texte libre en champs clé/valeur, chronologie et liste d'actions.",
    inputSchema: { texte: z.string() },
  },
  async ({ texte }) => json((await runPipeline(texte, { agents: ["structureur"] })).results.structureur)
);

server.registerTool(
  "rechercher_base",
  {
    title: "Rechercher dans la base de connaissances",
    description: "Recherche plein texte (BM25) dans les documents de référence du projet.",
    inputSchema: { requete: z.string(), nombre: z.number().int().optional() },
    annotations: { readOnlyHint: true },
  },
  async ({ requete, nombre }) => json(kb.search(requete, nombre ?? 5))
);

server.registerTool(
  "remplir_fiche_session",
  {
    title: "Remplir une fiche de session Surfrider",
    description:
      "Transforme le récit libre d'une session de surf (lieu, horaires, pollution observée, produits utilisés, symptômes) " +
      "en fiche structurée selon les données suivies par Surfrider, avec les champs manquants et les questions de relance.",
    inputSchema: {
      recit: z.string().describe("Récit libre du pratiquant"),
      aujourdhui: z.string().optional().describe("Date de référence AAAA-MM-JJ (par défaut aujourd'hui)"),
    },
  },
  async ({ recit, aujourdhui }) => json(await remplirFiche({ text: recit, aujourdhui }))
);

process.env.DOCAGENT_QUIET ??= "1"; // stdout est réservé au protocole MCP
startHealthMonitor();
await server.connect(new StdioServerTransport());
console.error(`DocAgent MCP prêt (${kb.chunks.length} passages en base).`);
