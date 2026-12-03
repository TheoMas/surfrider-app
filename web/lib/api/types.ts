// Contrat de l'API de DocAgent (/api/fiches et /api/ia), tel que le sérialiseur public le renvoie.
// appareil_id et client_uuid n'apparaissent jamais dans une réponse : ils ne sont pas dans ces types.

/** Conditions en cache (Open-Meteo via DocAgent, rafraîchies toutes les 30 min). null tant que rien n'est reçu. */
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
  source: "web" | "pwa" | "curl" | "mcp";
  statut: "verifiee" | "non_verifiee";
  cree_le: string;
};

export type SpotDetail = Omit<Spot, "sessions_du_mois" | "distance_km"> & {
  site_officiel: string | null;
  pollution_signalee: { dechets: number; eau_trouble: number; odeur: number; mousse_ou_irisation: number };
  dernieres_sessions: Session[];
};

export type Stats = {
  sessions: number;
  heures_dans_l_eau: number;
  non_verifiees: number;
  par_spot: Array<{ id: string; nom: string; ville: string; sessions: number; heures: number; dechets: number; eau_trouble: number; odeur: number; mousse_ou_irisation: number }>;
  par_mois: Array<{ mois: string; sessions: number; heures: number }>;
};

/** Fiche envoyée par le web ou la PWA (POST /api/fiches/sessions). Tout autre champ est refusé par DocAgent. */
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
