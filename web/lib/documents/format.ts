// Mise en forme des mesures DocAgent selon la langue (virgule décimale en français).
import { texte, type Langue } from "@/lib/i18n";
import type { Mesures } from "./types";

const locale = (l: Langue) => (l === "en" ? "en-GB" : "fr-FR");

export const nombre = (l: Langue, x: number | null | undefined) => Number(x ?? 0).toLocaleString(locale(l));

/** 1234 ms → « 1,2 s » (fr) ou « 1.2 s » (en). */
export const secondes = (l: Langue, ms: number | null | undefined) =>
  `${(Number(ms ?? 0) / 1000).toLocaleString(locale(l), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;

/** « 40 s », « 2 min » : délai du Retry-After. */
export function delai(s: number) {
  if (s < 60) return `${s} s`;
  const m = Math.ceil(s / 60);
  return m < 60 ? `${m} min` : `${Math.ceil(m / 60)} h`;
}

/** Mesures d'un agent : durée, tokens générés et lus, débit, modèles (désignés par leur rôle en public). */
export function ligneMesures(l: Langue, r: Mesures, avecModele = true) {
  const out = [secondes(l, r.ms)];
  if (r.tokens) out.push(texte(l, "documents.mesures.generes", { n: nombre(l, r.tokens) }));
  if (r.prompt_tokens) out.push(texte(l, "documents.mesures.lus", { n: nombre(l, r.prompt_tokens) }));
  if (r.tokens_per_s) out.push(texte(l, "documents.mesures.debit", { n: r.tokens_per_s.toLocaleString(locale(l)) }));
  if (avecModele && r.served_by?.length) out.push(r.served_by.join(" + "));
  return out.join(" · ");
}
