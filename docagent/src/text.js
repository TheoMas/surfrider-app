// Petits outils de traitement de texte partagés par les heuristiques et le RAG.

const STOPWORDS = new Set(
  "le la les un une des du de d l et ou mais donc or ni car a à au aux en dans par pour sur avec sans sous ce cet cette ces se sa son ses leur leurs qui que quoi dont où est sont été être avoir a ont il elle ils elles on nous vous je tu ne pas plus très the of and to in is are for on with".split(" ")
);

export function normalize(s) {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

export function tokenize(s) {
  return normalize(s)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
}

export function sentences(text) {
  // Une ligne = au moins une phrase (titres, puces), puis découpage sur la ponctuation.
  return text
    .split(/\n+/)
    .flatMap((line) => line.replace(/\s+/g, " ").split(/(?<=[.!?…])\s+/))
    .map((s) => s.replace(/^[#>*-]+\s*(\[ \]\s*)?/, "").trim())
    .filter(Boolean);
}

export function paragraphs(text) {
  return text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
}

/** Score de lisibilité simplifié (0-100) basé sur la longueur des phrases et des mots. */
export function readability(text) {
  const sents = sentences(text);
  const words = text.split(/\s+/).filter(Boolean);
  if (!sents.length || !words.length) return 0;
  const wordsPerSentence = words.length / sents.length;
  const charsPerWord = words.join("").length / words.length;
  const score = 120 - 1.6 * wordsPerSentence - 9 * charsPerWord;
  return Math.max(0, Math.min(100, Math.round(score)));
}

export const DATE_RE =
  /\b(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}(?:er)? (?:janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre)(?: \d{4})?)\b/gi;
