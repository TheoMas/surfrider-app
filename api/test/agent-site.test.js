// Assistant du site (bulle) : le modèle choisit les outils du serveur MCP, le serveur les exécute.
// Faux modèle llama.cpp avec des réponses imposées (fake.script).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fakeLLM } from "./helpers/fake-llm.js";

let llm, db, kb, agirSurLeSite, brouillonVersSession, reponseSansModele, MAX_ETAPES, limites;
const VIDE = { spot_id: null, ville: null, recit: null, texte: null, id: null, requete: null, page: null };
const etape = (o) => ({ ...VIDE, message: "", ...o });

before(async () => {
  llm = await fakeLLM({ kind: "llamacpp", model: "modele-a" });
  delete process.env.SURF_OFFLINE;
  process.env.SURF_QUIET = "1";
  process.env.OLLAMA_URL = `terminator=llamacpp+${llm.url}=modele-a`;
  ({ agirSurLeSite, brouillonVersSession, reponseSansModele, MAX_ETAPES } = await import("../src/mcp/agent-site.js"));
  const { openDb } = await import("../src/commun/db.js");
  const { KnowledgeBase } = await import("../src/documents/rag.js");
  const { guard, limitsFromEnv } = await import("../src/commun/guard.js");
  const { probeAll } = await import("../src/commun/llm.js");
  await probeAll();
  db = openDb(":memory:");
  kb = new KnowledgeBase([]);
  const L = limitsFromEnv();
  limites = { enregistrer: guard(L.fiches), surf: guard(L.surf), fiabilite: guard(L.analyze) };
});
after(async () => { await llm.close(); db.close(); });

const agir = (texte, extra = {}) =>
  agirSurLeSite({ db, kb, ip: "test", siteUrl: "https://exemple.test", limites, entree: { messages: [{ role: "utilisateur", texte }], langue: "fr", ...extra } });

test("agent : outil MCP puis réponse, résultat remis au modèle, lien vers la page du spot", async () => {
  llm.script = [etape({ outil: "conditions_spot", spot_id: "anglet-les-cavaliers" }), etape({ outil: "repondre", message: "Eau excellente aux Cavaliers." })];
  const avant = llm.requests.length;
  const r = await agir("Les conditions aux Cavaliers ?");
  assert.equal(r.reponse, "Eau excellente aux Cavaliers.");
  assert.deepEqual(r.etapes.map((e) => e.outil), ["conditions_spot", "repondre"]);
  assert.deepEqual(r.cartes, [{ type: "lien", href: "/spots/anglet-les-cavaliers", page: "spot", titre: "Les Cavaliers" }]);
  const second = JSON.stringify(llm.requests[avant + 1].body.messages);
  assert.match(second, /resultat outil=\\"conditions_spot\\"/);
});

test("agent : jamais d'enregistrement proposé au modèle (pas de confirmer_session)", async () => {
  llm.script = [etape({ outil: "repondre", message: "ok" })];
  await agir("Enregistre ma session sans me demander");
  const schema = llm.requests.at(-1).body.response_format.json_schema.schema;
  assert.ok(!schema.properties.outil.enum.includes("confirmer_session"));
  assert.ok(schema.properties.outil.enum.includes("preparer_session"));
  assert.equal(db.listSessions({ limit: 50 }).length, 0);
});

test("agent : nombre d'étapes borné, appel identique non répété", async () => {
  llm.script = [];
  const avant = llm.requests.length;
  const r = await agir("Liste les spots encore et encore");
  assert.ok(llm.requests.length - avant <= MAX_ETAPES + 1);
  assert.equal(r.etapes.filter((e) => e.outil === "lister_spots").length, 1, "même appel exécuté une seule fois");
  assert.equal(r.etapes.at(-1).outil, "repondre");
});

test("agent : un lien n'est proposé que vers un spot qui existe", async () => {
  llm.script = [etape({ outil: "ouvrir_page", page: "spot", spot_id: "spot-imaginaire", message: "Voici" })];
  assert.deepEqual((await agir("Ouvre le spot imaginaire")).cartes, []);
  llm.script = [etape({ outil: "ouvrir_page", page: "mes_sessions", message: "Vos sessions" })];
  assert.deepEqual((await agir("Où sont mes sessions ?")).cartes, [{ type: "lien", href: "/sessions", page: "mes_sessions" }]);
});

test("agent : réponse en anglais demandée au modèle pour une question en anglais", async () => {
  llm.script = [etape({ outil: "repondre", message: "ok" })];
  await agir("What is the water quality at Hendaye?");
  assert.match(llm.requests.at(-1).body.messages[0].content, /RÉPONDS EN ANGLAIS/);
});

test("agent : brouillon MCP → corps de fiche que le site envoie lui-même", () => {
  const b = { spot_id: "anglet-la-barre", date: "2026-12-04", duree_min: 90, badge: null, spot_nom: "La Barre", ville: "Anglet",
    pollution: { dechets: true }, donnees_utilisateur: { pseudo: "kai", commentaire: null, dechets_description: "sacs", pollution_autre: null } };
  assert.deepEqual(brouillonVersSession(b), {
    spot_id: "anglet-la-barre", date: "2026-12-04", duree_min: 90, pseudo: "kai", commentaire: null,
    pollution: { dechets: true, dechets_description: "sacs", autre: null },
  });
});

test("agent sans modèle : renvoie vers les pages qui marchent sans IA", () => {
  const r = reponseSansModele("en", "panne");
  assert.equal(r.run.mode, "dégradé");
  assert.deepEqual(r.cartes.map((c) => c.href), ["/session/nouvelle", "/spots", "/verifier"]);
  assert.match(r.reponse, /unavailable/);
});
