-- Schéma du lot 1 (renommage) : sessions.compte_id sans clé étrangère, pas encore de tables de comptes.
-- Base des fiches de session Surfrider : une seule source pour le web, curl, le MCP et le rapport.
-- Appliqué à chaque démarrage (CREATE … IF NOT EXISTS). Les changements d'une base existante (CHECK de
-- sessions.source, colonnes conjonctivite et compte_id) sont faits par migrer() dans db.js, de façon
-- idempotente. Un index sur une colonne ajoutée par migration se crée dans migrer(), pas ici.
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
  compte_id       TEXT,                  -- compte du créateur (api/src/comptes) ; NULL : fiche anonyme, curl, MCP ou démo — jamais exposé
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
