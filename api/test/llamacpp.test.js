// Serveur llama.cpp (llama-server, API compatible OpenAI) simulé.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

import { fakeLLM } from "./helpers/fake-llm.js";

let fake;
before(async () => {
  fake = await fakeLLM({ kind: "llamacpp", model: "gros-modele", number: 9, text: "réponse de llama.cpp" });
  delete process.env.DOCAGENT_OFFLINE;
  process.env.DOCAGENT_QUIET = "1";
  process.env.OLLAMA_URL = `terminator=llamacpp+${fake.url}=gros-modele`;
});
after(() => fake.close());

test("un serveur llama.cpp est appelé via /v1/chat/completions avec un schéma JSON", async () => {
  const { runPipeline } = await import("../src/documents/orchestrator.js");
  const r = await runPipeline("Le budget est de 10 €.", { agents: ["synthese"] });
  assert.equal(r.runs.synthese.mode, "ia");
  assert.deepEqual(r.runs.synthese.served_by, ["terminator · gros-modele"]);
  assert.equal(r.results.synthese.tldr, "réponse de llama.cpp");
  assert.equal(r.runs.synthese.tokens, 60);
  assert.equal(r.runs.synthese.tokens_per_s, 30);
  const req = fake.requests.at(-1);
  assert.equal(req.url, "/v1/chat/completions");
  assert.equal(req.body.response_format.type, "json_schema");
  assert.equal(req.body.chat_template_kwargs.enable_thinking, false);
  assert.equal(req.body.stream, true);
});

test("préchargement et liste des modèles passent par /health et /v1/models", async () => {
  const { warmUp, installedModels } = await import("../src/commun/llm.js");
  assert.match((await warmUp())[0], /prêt \(llama\.cpp\)/);
  assert.ok((await installedModels())[0].models.includes("gros-modele"));
});
