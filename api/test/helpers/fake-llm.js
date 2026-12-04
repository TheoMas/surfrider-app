// Faux serveur LLM pour les tests : imite Ollama (/api/chat en NDJSON) ou llama.cpp
// (/v1/chat/completions en SSE), avec des pannes déclenchables via `fake.mode` :
//   ok        réponse normale, en plusieurs morceaux
//   hang      accepte la connexion et ne répond jamais (machine figée)
//   stall     envoie un morceau puis se tait (flux bloqué)
//   die       envoie un morceau puis coupe la connexion
//   error500  répond HTTP 500
//   badjson   répond un texte qui n'est pas du JSON
//   trickle   machine lente mais saine : des tokens (espaces) toutes les 100 ms pendant `trickleMs`, puis la réponse
// La réponse est un objet minimal valide pour le schéma demandé (comme un modèle contraint).
import http from "node:http";

export function sample(s, { number = 7, bool = true, text = "texte" } = {}) {
  const branches = s.anyOf ?? s.oneOf;
  if (branches) return sample(branches.find((x) => x.type !== "null") ?? branches[0], { number, bool, text });
  const t = Array.isArray(s.type) ? s.type[0] : s.type;
  if (s.enum) return s.enum[0];
  if (t === "object") return Object.fromEntries((s.required ?? []).map((k) => [k, sample(s.properties[k], { number, bool, text })]));
  if (t === "array") return [sample(s.items, { number, bool, text })];
  if (t === "number" || t === "integer") return number;
  if (t === "boolean") return bool;
  return text;
}

/**
 * @param {{ kind?: "ollama"|"llamacpp", model: string, number?: number, bool?: boolean, text?: string, models?: string[] }} opts
 */
export async function fakeLLM({ kind = "ollama", model, number = 7, bool = true, text, models } = {}) {
  const fake = { mode: "ok", calls: 0, maxConcurrent: 0, active: 0, aborted: 0, requests: [], delayMs: 0, trickleMs: 2000, url: null };
  text ??= `texte de ${model}`;
  const sockets = new Set();
  const server = http.createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", async () => {
      // santé et liste des modèles
      if (req.method === "GET") {
        if (fake.mode === "hang") return; // figé : ne répond même pas à la sonde
        res.setHeader("Content-Type", "application/json");
        if (req.url === "/api/tags") return res.end(JSON.stringify({ models: (models ?? [model]).map((name) => ({ name, size: 1e9 })) }));
        if (req.url === "/health") return res.end('{"status":"ok"}');
        if (req.url === "/v1/models") return res.end(JSON.stringify({ data: [{ id: model }] }));
        return res.end("{}");
      }
      const body = JSON.parse(b || "{}");
      if (req.url === "/api/generate") return res.end("{}"); // préchargement / déchargement
      fake.calls++;
      fake.requests.push({ url: req.url, body });
      fake.active++;
      fake.maxConcurrent = Math.max(fake.maxConcurrent, fake.active);
      let done = false;
      const end = () => { if (!done) { done = true; fake.active--; } };
      res.on("close", () => { if (!res.writableFinished) fake.aborted++; end(); });

      if (fake.mode === "hang") return;
      if (fake.mode === "error500") { res.statusCode = 500; res.end("erreur interne simulée"); return end(); }
      if (fake.delayMs) await new Promise((r) => setTimeout(r, fake.delayMs));

      const schema = kind === "llamacpp" ? body.response_format.json_schema.schema : body.format;
      // fake.script : réponses imposées, une par appel, dans l'ordre (puis retour à la réponse minimale).
      const impose = fake.script?.length ? fake.script.shift() : null;
      const content = fake.mode === "badjson" ? "ceci n'est pas du JSON" : JSON.stringify(impose ?? sample(schema, { number, bool, text }));
      const chunks = content.match(/.{1,12}/gs) ?? [""];

      if (kind === "ollama") {
        res.setHeader("Content-Type", "application/x-ndjson");
        const line = (o) => res.write(JSON.stringify(o) + "\n");
        if (fake.mode === "stall" || fake.mode === "die") {
          line({ message: { content: chunks[0] }, done: false });
          if (fake.mode === "die") setTimeout(() => res.destroy(), 20);
          return;
        }
        if (fake.mode === "trickle") {
          for (let t = 0; t < fake.trickleMs && !res.destroyed; t += 100) { line({ message: { content: " " }, done: false }); await new Promise((r) => setTimeout(r, 100)); }
          if (res.destroyed) return;
        }
        for (const c of chunks) line({ message: { content: c }, done: false });
        line({ message: { content: "" }, done: true, done_reason: "stop", prompt_eval_count: 100, eval_count: 50, eval_duration: 1e9 });
        res.end();
      } else {
        res.setHeader("Content-Type", "text/event-stream");
        const sse = (o) => res.write(`data: ${typeof o === "string" ? o : JSON.stringify(o)}\n\n`);
        if (fake.mode === "stall" || fake.mode === "die") {
          sse({ choices: [{ delta: { content: chunks[0] } }] });
          if (fake.mode === "die") setTimeout(() => res.destroy(), 20);
          return;
        }
        for (const c of chunks) sse({ choices: [{ delta: { content: c }, finish_reason: null }] });
        sse({ choices: [{ delta: {}, finish_reason: "stop" }], timings: { predicted_ms: 2000, predicted_n: 60 } });
        sse({ choices: [], usage: { prompt_tokens: 120, completion_tokens: 60 } });
        sse("[DONE]");
        res.end();
      }
      end();
    });
  });
  server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  fake.url = `http://127.0.0.1:${server.address().port}`;
  fake.close = () => new Promise((r) => { for (const s of sockets) s.destroy(); server.close(r); });
  return fake;
}
