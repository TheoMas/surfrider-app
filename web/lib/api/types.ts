// Contrat de l'API Surfrider (/api/fiches et /api/ia), tel que le sérialiseur public le renvoie.
// appareil_id et client_uuid n'apparaissent jamais dans une réponse : ils ne sont pas dans ces types.

/** Conditions en cache (Open-Meteo via l'API, rafraîchies toutes les 30 min). null tant que rien n'est reçu. */
export type Houle = { hauteur_m: number | null; periode_s: number | null; direction_deg: number | null };
export type Conditions = {
  heure?: string;
  houle?: Houle;
  houle_fond?: Houle;
  eau_c?: number | null;
  maree?: { pleine_mer: string | null; basse_mer: string | null };
  vent?: { vitesse_kmh: number | null; rafales_kmh: number | null; direction_deg: number | null };
  air_c?: number | null;
  code_meteo?: number | null;
  recu_le: string;
  /** Heure de la dernière réponse de l'API marine (houle, eau) et de l'API météo (vent, air). recu_le = la plus ancienne. */
  marine_recu_le?: string | null;
  meteo_recu_le?: string | null;
} | null;

export type Spot = {
  id: string;
  nom: string;
  ville: string;
  lat: number;
  lon: number;
  qualite_officielle: "excellente" | "bonne" | "suffisante" | "insuffisante" | null;
  conditions: Conditions;
  sessions_du_mois: number;
  distance_km?: number;
};

export type Pollution = {
  dechets?: boolean | null;
  dechets_description?: string | null;
  eau_trouble?: boolean | null;
  odeur?: boolean | null;
  mousse_ou_irisation?: boolean | null;
  autre?: string | null;
};

export type Frequentation = {
  baigneurs?: number | null;
  pratiquants?: number | null;
  bateaux_peche?: number | null;
  bateaux_loisir?: number | null;
  bateaux_voile?: number | null;
};

export type Session = {
  id: string;
  pseudo: string | null;
  spot_id: string;
  spot_nom?: string;
  ville?: string;
  date: string;
  heure_debut: string | null;
  heure_fin: string | null;
  duree_min: number | null;
  discipline: string | null;
  frequentation: Frequentation;
  produits: string[];
  pollution: Pollution;
  commentaire: string | null;
  conditions: Conditions;
  source: "web" | "pwa" | "curl" | "mcp" | "demo";
  statut: "verifiee" | "non_verifiee";
  cree_le: string;
};

export type SpotDetail = Omit<Spot, "sessions_du_mois" | "distance_km"> & {
  site_officiel: string | null;
  pollution_signalee: { dechets: number; eau_trouble: number; odeur: number; mousse_ou_irisation: number };
  /** Nombre de dernières sessions (hors démo) sur lesquelles pollution_signalee est calculée. */
  sessions_comptees?: number;
  dernieres_sessions: Session[];
};

export type Stats = {
  sessions: number;
  heures_dans_l_eau: number;
  non_verifiees: number;
  /** Fiches de démonstration, exclues de tous les agrégats (comptées ici seulement). */
  demo?: number;
  /** true : les agrégats comptent aussi les fiches non vérifiées (leur nombre : non_verifiees). */
  inclut_non_verifiees?: boolean;
  par_spot: Array<{ id: string; nom: string; ville: string; sessions: number; heures: number; dechets: number; eau_trouble: number; odeur: number; mousse_ou_irisation: number }>;
  par_mois: Array<{ mois: string; sessions: number; heures: number }>;
};

/** Fiche envoyée par le web ou la PWA (POST /api/fiches/sessions). Tout autre champ est refusé par l'API. */
export type NouvelleSession = {
  client_uuid?: string;
  appareil_id?: string;
  pseudo?: string | null;
  spot_id: string;
  date: string;
  heure_debut?: string | null;
  heure_fin?: string | null;
  duree_min?: number | null;
  discipline?: string | null;
  frequentation?: Frequentation;
  produits?: string[];
  pollution?: Pollution;
  commentaire?: string | null;
  source?: "web" | "pwa";
};

/** Brouillon renvoyé par POST /api/ia/surf/session (récit libre → fiche, n'enregistre rien). */
export type Brouillon = {
  fiche: {
    ville: string | null; spot: string | null; activite: string | null; date: string | null;
    heure_debut: string | null; heure_fin: string | null; duree_minutes: number | null;
    frequentation: Frequentation; produits: string[]; pollution: Pollution; symptomes: string[];
    conditions: Record<string, string | null>; remarques: string | null; waterman: string | null;
  };
  manquants: Array<{ champ: string; question: string }>;
  anomalies: Array<{ champ: string; message: string }>;
  donnees_sensibles: string | null;
  run?: { mode: "ia" | "dégradé"; reason: string | null; ms: number };
};

/** Un critère de fiabilité (POST /api/ia/fiabilite). */
export type CritereFiabilite = {
  id: string;
  nom: string;
  poids: number;
  score: number; // sur 10
  ecart: number | null;
  avis: Array<{ par: string; score: number; justification: string }>;
  justification: string;
  extraits: string[];
};

export type Fiabilite = {
  id: string;
  fiabilite: {
    score_global: number; // sur 100
    verdict: string;
    incertitude_points: number | null;
    avis_independants: number;
    criteres: CritereFiabilite[];
    incertitudes: string[];
    methode: string;
  } | null;
  run?: { mode?: string; reason?: string | null; ms?: number } | null;
};

export type Modification = { avant: string; apres: string; raison: string };
export type ReponseChat = {
  reponse: string;
  modifications: Modification[];
  ecartees: number;
  run?: { mode: "ia" | "dégradé"; reason: string | null; ms: number };
};

// ── Comptes (contrat comptes, section 3) ──
export type Role = "surfeur" | "equipe" | "admin";
/** Compte connecté, tel que /api/compte/moi le renvoie (jamais de hash, de jeton ni d'appareil_id). */
export type Compte = { id: string; pseudo: string; role: Role; cree_le: string };

/** Symptômes d'une fiche, visibles par leur seul auteur (historique). Forme tolérante : booléens + « autre », ou liste de clés. */
export type SymptomesFiche = Record<string, boolean | string | null> | string[] | null;

/** Fiche de l'historique du compte : fiche publique + ses symptômes éventuels. */
export type FicheHistorique = Session & { symptomes?: SymptomesFiche };

export type StatsPerso = {
  sessions: number;
  minutes: number;
  spots: Array<{ id: string; nom: string; sessions: number }>;
  pollutions: Record<string, number>;
};

export type Historique = { fiches: FicheHistorique[]; stats: StatsPerso };

/** Ligne de /api/admin/comptes. */
export type CompteAdmin = { id: string; pseudo: string; role: Role; cree_le: string; derniere_connexion: string | null; fiches: number };
/** Assistant du site (bulle) : POST /api/ia/agent. N'enregistre rien ; les cartes sont affichées par le site. */
export type MessageAgent = { role: "utilisateur" | "assistant"; texte: string };
export type CarteAgent =
  | { type: "session"; fiche: NouvelleSession; spot_nom: string | null; ville: string | null; relances: string[] }
  | { type: "lien"; href: string; page: string; titre?: string | null }
  | { type: "fiabilite"; score: number; verdict: string; incertitude: number | null; texte?: string | null; resultat?: NonNullable<Fiabilite["fiabilite"]>; mode?: string };
export type ReponseAgent = {
  reponse: string;
  cartes: CarteAgent[];
  etapes: Array<{ outil: string; ok?: boolean; page?: string }>;
  run: { mode: string; ms: number; reason?: string | null };
};
