// Types de DocAgent (vérification de documents par agents d'IA), tels que l'API les renvoie
// (api/src/documents/orchestrator.js, routes.js). En public, aucun nom de machine : seulement des rôles.

/** Un agent et ce qu'il fait (GET /api/ia/status → roles). */
export type RoleAgent = { id: string; label: string; role: string; pendant: string };

/** Mesures d'un agent terminé (événement agent_done, rapport.runs). */
export type Mesures = {
  ms?: number;
  tokens?: number;
  prompt_tokens?: number;
  tokens_per_s?: number | null;
  served_by?: string[];
  reason?: string | null;
};

/** État d'un agent pendant l'analyse, côté page. */
export type EtatAgent = "attente" | "running" | "ia" | "degrade" | "annule";
export type SuiviAgent = Mesures & { etat: Exclude<EtatAgent, "attente">; debut?: number };

export type InfoDocument = { nom: string; format: string; caracteres: number; tronque: boolean };

export type Probleme = {
  type: string;
  gravite: string;
  explication: string;
  extrait?: string;
  suggestion: string;
  source?: string;
  verifie_par?: string;
  confirme?: boolean;
  commentaire_relecteur?: string;
  raison_ecart?: string;
};

export type Critere = {
  id?: string;
  nom: string;
  poids: number;
  score: number;
  ecart?: number | null;
  justification: string;
  extraits?: string[];
  avis: Array<{ par: string; score: number }>;
};

export type Resultats = {
  synthese?: { tldr: string; resume: string; points_cles: string[] };
  correcteur?: {
    texte_corrige: string;
    corrections: Array<{ original: string; correction: string; type: string; explication: string }>;
  };
  coherence?: {
    score_coherence: number;
    detecte_par: string;
    methode: string;
    verification?: { statut?: string; par?: string; raison?: string };
    problemes: Probleme[];
    ecartes?: Probleme[];
  };
  fiabilite?: {
    score_global: number;
    incertitude_points?: number | null;
    verdict: string;
    methode: string;
    avis_independants?: number;
    modeles: string[];
    criteres: Critere[];
    incertitudes: string[];
  };
  structureur?: {
    champs: Array<{ cle: string; valeur: string; categorie: string }>;
    dates: Array<{ date: string; evenement: string }>;
    actions: Array<{ action: string; responsable?: string; echeance?: string }>;
  };
  analyste?: {
    titre: string;
    type_document: string;
    langue: string;
    sujet: string;
    public_cible: string;
    ton: string;
    sections: Array<{ titre: string; resume?: string }>;
    entites: Array<{ type: string; valeur: string }>;
  };
};

export type Rapport = {
  id: string;
  createdAt: string;
  ai: { available: boolean; reason?: string | null };
  stats: { caracteres: number; mots: number; lisibilite_avant: number; lisibilite_apres?: number };
  results: Resultats;
  runs: Record<string, Mesures & { mode: string }>;
  frugalite: {
    tokens_generes: number;
    tokens_lus: number;
    duree_totale_ms: number;
    serveurs?: string[];
    confidentialite: "machine" | "réseau privé" | "internet" | string;
    donnees_envoyees_hors_machine: string;
  };
};

/** Événements du flux SSE de /api/ia/analyze et /api/ia/verifier. */
export type EvenementFlux =
  | ({ type: "document"; texte: string } & InfoDocument)
  | { type: "agent_start"; agent: string; label?: string }
  | ({ type: "agent_done"; agent: string; label?: string; mode: string } & Mesures)
  | { type: "done"; report: Rapport }
  | { type: "error"; message: string };
