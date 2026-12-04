// Symptômes déjà déclarés sur une fiche : seul leur auteur les reçoit de l'API (historique du compte),
// ils ne sont jamais publics. Forme tolérante : { gastro: true, autre: "…" } ou ["gastro", …].
import type { SymptomesFiche } from "@/lib/api/types";
import { Bi, T } from "@/components/i18n/T";
import { libelleL } from "@/lib/i18n";

export function lireSymptomes(s: SymptomesFiche | undefined): { cles: string[]; autre: string | null } {
  if (!s) return { cles: [], autre: null };
  if (Array.isArray(s)) return { cles: s.filter((k) => k !== "autre"), autre: null };
  const cles = Object.entries(s).filter(([k, v]) => v === true && k !== "autre" && k !== "consentement").map(([k]) => k);
  const autre = typeof s.autre === "string" && s.autre.trim() ? s.autre.trim() : null;
  return { cles, autre };
}

export function SymptomesDeclares({ symptomes, className = "" }: { symptomes: SymptomesFiche | undefined; className?: string }) {
  const { cles, autre } = lireSymptomes(symptomes);
  if (!cles.length && !autre) return null;
  const liste = (l: "fr" | "en") => cles.map((k) => libelleL(l, "symptome", k)).concat(autre ? [autre] : []).join(", ");
  return (
    <p className={`sf-micro text-texte-doux ${className}`}>
      <span className="font-bold text-texte"><T k="historique.vosSymptomes" /></span> <Bi fr={liste("fr")} en={liste("en")} />.{" "}
      <T k="historique.symptomesPrives" />
    </p>
  );
}
