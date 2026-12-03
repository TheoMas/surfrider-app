// RAG frugal : index BM25 en mémoire sur les fichiers .md/.txt du dossier knowledge/.
// Aucun service d'embeddings nécessaire, tout tourne hors ligne.
// Mettez-y les documents de référence du projet principal (règles, FAQ, données…).
import fs from "node:fs";
import path from "node:path";
import { paragraphs, tokenize } from "./text.js";

const K1 = 1.5;
const B = 0.75;

export class KnowledgeBase {
  constructor() {
    this.chunks = [];
    this.df = new Map();
    this.avgLen = 0;
  }

  static fromDir(dir) {
    const kb = new KnowledgeBase();
    if (fs.existsSync(dir)) {
      for (const f of fs.readdirSync(dir).filter((f) => /\.(md|txt)$/i.test(f))) {
        kb.add(f, fs.readFileSync(path.join(dir, f), "utf8"));
      }
    }
    return kb;
  }

  add(name, text) {
    paragraphs(text).forEach((p, i) => {
      const tokens = tokenize(p);
      if (!tokens.length) return;
      this.chunks.push({ id: `${name}#${i + 1}`, text: p, tokens });
      for (const t of new Set(tokens)) this.df.set(t, (this.df.get(t) || 0) + 1);
    });
    this.avgLen = this.chunks.reduce((s, c) => s + c.tokens.length, 0) / (this.chunks.length || 1);
  }

  search(query, k = 4) {
    const q = [...new Set(tokenize(query))];
    const N = this.chunks.length;
    return this.chunks
      .map((c) => {
        let score = 0;
        for (const t of q) {
          const tf = c.tokens.filter((x) => x === t).length;
          if (!tf) continue;
          const idf = Math.log(1 + (N - this.df.get(t) + 0.5) / (this.df.get(t) + 0.5));
          score += idf * ((tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * c.tokens.length) / this.avgLen)));
        }
        return { id: c.id, text: c.text, score: Math.round(score * 100) / 100 };
      })
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }
}
