// Suivi d'une analyse DocAgent : état de chaque agent, totaux en direct, rapport final. Fonctions pures
// (réducteur React), sans texte d'interface : la page traduit avec les clés documents.*.
import type { EvenementFlux, InfoDocument, Rapport, SuiviAgent } from "./types";

/** Ordre et identifiants par défaut (si GET /api/ia/status ne répond pas). */
export const AGENTS_PAR_DEFAUT = ["analyste", "structureur", "coherence", "fiabilite", "correcteur", "synthese", "verification"];

export type Phase = "repos" | "cours" | "fini" | "refus";

export type Suivi = {
  phase: Phase;
  debut: number;
  fin: number | null;
  runs: Record<string, SuiviAgent>;
  document: InfoDocument | null;
  rapport: Rapport | null;
  /** Erreur signalée dans le flux (type « error ») : l'analyse s'arrête. */
  erreurFlux: string | null;
};

export const SUIVI_VIDE: Suivi = { phase: "repos", debut: 0, fin: null, runs: {}, document: null, rapport: null, erreurFlux: null };

export type Action =
  | { type: "debut"; maintenant: number }
  | { type: "evenement"; e: EvenementFlux; maintenant: number }
  | { type: "fin"; maintenant: number }
  | { type: "refus" };

export function reduire(s: Suivi, a: Action): Suivi {
  switch (a.type) {
    case "debut":
      return { ...SUIVI_VIDE, phase: "cours", debut: a.maintenant };
    case "refus":
      return { ...SUIVI_VIDE, phase: "refus" };
    case "fin": {
      if (s.phase !== "cours" && s.phase !== "fini") return s;
      // Flux terminé (ou arrêté) : un agent encore « en cours » n'a pas fini, il est annulé.
      const runs = Object.fromEntries(Object.entries(s.runs).map(([id, r]) => [id, r.etat === "running" ? { etat: "annule" as const } : r]));
      return { ...s, runs, phase: "fini", fin: s.fin ?? a.maintenant };
    }
    case "evenement": {
      const e = a.e;
      if (e.type === "document") {
        const { nom, format, caracteres, tronque } = e;
        return { ...s, document: { nom, format, caracteres, tronque } };
      }
      if (e.type === "agent_start") return { ...s, runs: { ...s.runs, [e.agent]: { etat: "running", debut: a.maintenant } } };
      if (e.type === "agent_done") {
        const etat = e.mode === "ia" ? "ia" : e.mode === "annulé" ? "annule" : "degrade";
        const { ms, tokens, prompt_tokens, tokens_per_s, served_by, reason } = e;
        return { ...s, runs: { ...s.runs, [e.agent]: { etat, ms, tokens, prompt_tokens, tokens_per_s, served_by, reason } } };
      }
      if (e.type === "done") return { ...s, rapport: e.report, phase: "fini", fin: a.maintenant };
      if (e.type === "error") return { ...s, erreurFlux: e.message, phase: "fini", fin: a.maintenant };
      return s;
    }
  }
}

/**
 * La vérification croisée n'a pas d'événement à elle : le second modèle travaille dans cohérence et
 * fiabilité. Son état se déduit des deux (comme l'ancienne page /docagent).
 */
export function verificationCroisee(runs: Record<string, SuiviAgent>): (SuiviAgent & { seulModele?: boolean }) | null {
  const c = runs.coherence, f = runs.fiabilite;
  if (!c && !f) return null;
  const enCours = [c, f].filter((x) => x?.etat === "running") as SuiviAgent[];
  if (enCours.length) return { etat: "running", debut: Math.min(...enCours.map((x) => x.debut ?? Date.now())) };
  const modeles = [...new Set([c, f].flatMap((x) => x?.served_by ?? []))];
  const ok = c?.etat === "ia" || f?.etat === "ia";
  if (!ok) return { etat: "degrade" };
  return { etat: "ia", ms: Math.max(c?.ms ?? 0, f?.ms ?? 0), served_by: modeles, seulModele: modeles.length < 2 };
}

/** Totaux en direct : agents terminés, tokens générés et lus. */
export function totaux(runs: Record<string, SuiviAgent>) {
  const v = Object.values(runs);
  const finis = v.filter((r) => r.etat !== "running");
  return {
    finis: finis.length,
    // 6 agents émettent des événements (la vérification croisée est déduite).
    attendus: Math.max(v.length, 6),
    tokens: finis.reduce((a, r) => a + (r.tokens ?? 0), 0),
    lus: finis.reduce((a, r) => a + (r.prompt_tokens ?? 0), 0),
  };
}
