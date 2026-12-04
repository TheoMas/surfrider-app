-- Base des fiches de session Surfrider : une seule source pour le web, curl, le MCP et le rapport.
-- Appliqué à chaque démarrage (CREATE … IF NOT EXISTS). Les changements d'une base existante (CHECK de
-- sessions.source, colonnes conjonctivite et compte_id) sont faits par migrer() dans db.js, de façon
-- idempotente. Un index sur une colonne ajoutée par migration se crée dans migrer(), pas ici.
-- Les tables des comptes (comptes, sessions_connexion) sont nouvelles : CREATE … IF NOT EXISTS suffit.
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS spots (
  id                 TEXT PRIMARY KEY,   -- slug : 'anglet-les-cavaliers'
  nom                TEXT NOT NULL,
  ville              TEXT NOT NULL,
  lat                REAL NOT NULL,
  lon                REAL NOT NULL,
  site_officiel      TEXT,               -- site de baignade officiel rattaché (CSV data.gouv.fr)
  qualite_officielle TEXT                -- excellente, bonne, suffisante, insuffisante
);

CREATE TABLE IF NOT EXISTS conditions_cache (
  spot_id  TEXT PRIMARY KEY REFERENCES spots(id),
  donnees  TEXT NOT NULL,                -- JSON : houle, vent, marée, température de l'eau
  recu_le  TEXT NOT NULL                 -- heure de la dernière réponse d'Open-Meteo
);

CREATE TABLE IF NOT EXISTS sessions (
  id              TEXT PRIMARY KEY,      -- uuid généré par le serveur
  client_uuid     TEXT UNIQUE,           -- généré par la PWA : rejouer l'envoi ne crée pas de doublon
  appareil_id     TEXT,                  -- identifiant anonyme de l'appareil (« mes sessions ») — jamais exposé
  compte_id       TEXT REFERENCES comptes(id) ON DELETE SET NULL, -- compte du créateur (api/src/comptes) ; NULL : fiche anonyme, curl, MCP ou démo — jamais exposé
  pseudo          TEXT,
  spot_id         TEXT NOT NULL REFERENCES spots(id),
  date            TEXT NOT NULL,         -- 'YYYY-MM-DD'
  heure_debut     TEXT,                  -- 'HH:MM'
  heure_fin       TEXT,
  duree_min       INTEGER,
  discipline      TEXT,
  baigneurs       INTEGER,
  pratiquants     INTEGER,
  bateaux_peche   INTEGER,
  bateaux_loisir  INTEGER,
  bateaux_voile   INTEGER,
  produits        TEXT,                  -- JSON : ["creme_solaire", "cigarette", …]
  pollution       TEXT,                  -- JSON : {"dechets":true, "eau_trouble":true, …}
  commentaire     TEXT,
  conditions      TEXT,                  -- JSON : instantané Open-Meteo au moment de l'enregistrement
  source          TEXT NOT NULL CHECK (source IN ('web','pwa','curl','mcp','demo')), -- demo : fiches de démonstration (seed)
  statut          TEXT NOT NULL CHECK (statut IN ('verifiee','non_verifiee')),
  cree_le         TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS sessions_spot_date ON sessions (spot_id, date);
CREATE INDEX IF NOT EXISTS sessions_appareil  ON sessions (appareil_id);

CREATE TABLE IF NOT EXISTS symptomes (
  session_id      TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  consentement_le TEXT NOT NULL,         -- horodatage du consentement explicite (RGPD art. 9)
  otite           INTEGER NOT NULL DEFAULT 0, -- clé « orl » (otite, nez, gorge) : ancien nom de colonne gardé
  gastro          INTEGER NOT NULL DEFAULT 0,
  irritation      INTEGER NOT NULL DEFAULT 0,
  conjonctivite   INTEGER NOT NULL DEFAULT 0,
  autre           TEXT,
  declare_le      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS brouillons_mcp (
  id         TEXT PRIMARY KEY,           -- renvoyé par preparer_session
  fiche      TEXT NOT NULL,              -- JSON de la fiche proposée
  expire_le  TEXT NOT NULL,              -- création + 10 min
  consomme   INTEGER NOT NULL DEFAULT 0  -- un brouillon ne s'enregistre qu'une fois
);

-- ───────── Comptes (api/src/comptes) ─────────
-- Jamais de mot de passe ni de jeton en clair : scrypt (sel 16 octets) pour le mot de passe, sha256 pour les
-- jetons (session de connexion, jeton personnel), qui sont 32 octets aléatoires. Aucune de ces colonnes ne sort
-- dans une réponse (sérialiseur comptepublic de comptes/comptes.js).
CREATE TABLE IF NOT EXISTS comptes (
  id                 TEXT PRIMARY KEY,   -- uuid
  pseudo             TEXT NOT NULL,      -- tel que saisi (NFC), affiché
  pseudo_cle         TEXT NOT NULL UNIQUE, -- pseudo en minuscules (NFKC) : unicité sans casse, accents compris
  mdp_hash           TEXT NOT NULL,      -- scrypt (N=2^15, r=8, p=1, 64 octets), hex
  mdp_sel            TEXT NOT NULL,      -- 16 octets aléatoires, hex
  role               TEXT NOT NULL CHECK (role IN ('surfeur','equipe','admin')),
  cree_le            TEXT NOT NULL DEFAULT (datetime('now')),
  derniere_connexion TEXT,
  jeton_hash         TEXT UNIQUE,        -- sha256 du jeton personnel (équipe, admin : curl) ; NULL : aucun
  jeton_cree_le      TEXT
);

CREATE TABLE IF NOT EXISTS sessions_connexion (
  jeton_hash  TEXT PRIMARY KEY,          -- sha256 du cookie surf_session
  compte_id   TEXT NOT NULL REFERENCES comptes(id) ON DELETE CASCADE,
  expire_le   TEXT NOT NULL,             -- 'AAAA-MM-JJ HH:MM:SS' UTC, glissant (30 j surfeur, 12 h équipe et admin)
  cree_le     TEXT NOT NULL DEFAULT (datetime('now')),
  user_agent  TEXT                       -- 120 caractères au plus, pour reconnaître ses appareils
);
CREATE INDEX IF NOT EXISTS sessions_connexion_compte ON sessions_connexion (compte_id);
