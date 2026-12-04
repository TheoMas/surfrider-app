// Base SQLite des fiches de session (node:sqlite, intégré à Node 24, sans dépendance).
// Une seule source pour le web, curl, le MCP et le rapport. Aucun modèle d'IA ici :
// tout répond vite, même quand les modèles sont indisponibles.
// Fiches de démonstration (source « demo ») : visibles dans les listes avec un badge, mais jamais comptées
// dans les agrégats (stats, sessions du mois, pollution signalée), ni dans l'export CSV ni dans le rapport.
import { DatabaseSync } from "node:sqlite";
import { randomUUID, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA = fs.readFileSync(path.join(here, "schema.sql"), "utf8");
const SEED = path.join(here, "..", "..", "seed", "spots.json");

const json = (v) => (v === undefined || v === null ? null : JSON.stringify(v));
const parse = (v, def = null) => { try { return v ? JSON.parse(v) : def; } catch { return def; } };

/** Distance à vol d'oiseau en km (formule de haversine). */
export function distanceKm(lat1, lon1, lat2, lon2) {
  const r = (d) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lon2 - lon1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

/**
 * Fiche telle qu'on peut la montrer à n'importe qui : LE seul sérialiseur public (web, curl, MCP).
 * appareil_id (clé d'accès à « mes sessions » et aux symptômes) et client_uuid ne sortent jamais.
 * Les symptômes ne sont pas dans la table sessions : ils ne peuvent pas fuiter par ici.
 */
export function ficheItemPublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    pseudo: row.pseudo,
    spot_id: row.spot_id,
    ...(row.spot_nom !== undefined && { spot_nom: row.spot_nom, ville: row.spot_ville }),
    date: row.date,
    heure_debut: row.heure_debut,
    heure_fin: row.heure_fin,
    duree_min: row.duree_min,
    discipline: row.discipline,
    frequentation: {
      baigneurs: row.baigneurs, pratiquants: row.pratiquants,
      bateaux_peche: row.bateaux_peche, bateaux_loisir: row.bateaux_loisir, bateaux_voile: row.bateaux_voile,
    },
    produits: parse(row.produits, []),
    pollution: parse(row.pollution, {}),
    commentaire: row.commentaire,
    conditions: parse(row.conditions),
    source: row.source,
    statut: row.statut,
    cree_le: row.cree_le,
  };
}

const SELECT_SESSION = `SELECT s.*, sp.nom AS spot_nom, sp.ville AS spot_ville FROM sessions s JOIN spots sp ON sp.id = s.spot_id`;

export function openDb(file = process.env.SURF_DB || path.join(here, "..", "..", "data", "fiches.db")) {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  migrer(db);
  seedSpots(db);

  const tx = (fn) => {
    db.exec("BEGIN IMMEDIATE");
    try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; }
  };

  const api = {
    db,
    close: () => db.close(),

    spotExiste: (id) => !!db.prepare("SELECT 1 FROM spots WHERE id = ?").get(id),

    /** Spots, triés par distance si une position est donnée. */
    listSpots({ lat, lon } = {}) {
      const mois = new Date().toISOString().slice(0, 7);
      const rows = db.prepare(`
        SELECT sp.*, c.donnees AS cond, c.recu_le AS cond_recu_le,
          (SELECT COUNT(*) FROM sessions s WHERE s.spot_id = sp.id AND substr(s.date, 1, 7) = ? AND s.source != 'demo') AS sessions_du_mois
        FROM spots sp LEFT JOIN conditions_cache c ON c.spot_id = sp.id ORDER BY sp.lat`).all(mois);
      const hasPos = Number.isFinite(lat) && Number.isFinite(lon);
      const out = rows.map((r) => ({
        id: r.id, nom: r.nom, ville: r.ville, lat: r.lat, lon: r.lon, qualite_officielle: r.qualite_officielle,
        conditions: r.cond ? { ...parse(r.cond), recu_le: r.cond_recu_le } : null,
        sessions_du_mois: r.sessions_du_mois,
        ...(hasPos && { distance_km: Math.round(distanceKm(lat, lon, r.lat, r.lon) * 10) / 10 }),
      }));
      return hasPos ? out.sort((a, b) => a.distance_km - b.distance_km) : out;
    },

    /** Un spot, ses conditions en cache et ses dernières sessions. */
    getSpot(id, { limit = 10 } = {}) {
      const r = db.prepare(`SELECT sp.*, c.donnees AS cond, c.recu_le AS cond_recu_le FROM spots sp LEFT JOIN conditions_cache c ON c.spot_id = sp.id WHERE sp.id = ?`).get(id);
      if (!r) return null;
      const sessions = api.listSessions({ spot: id, limit });
      const signalements = { dechets: 0, eau_trouble: 0, odeur: 0, mousse_ou_irisation: 0 };
      const comptees = sessions.filter((s) => s.source !== "demo"); // les fiches de démo ne comptent pas
      for (const s of comptees) for (const k of Object.keys(signalements)) if (s.pollution?.[k]) signalements[k]++;
      return {
        id: r.id, nom: r.nom, ville: r.ville, lat: r.lat, lon: r.lon,
        site_officiel: r.site_officiel, qualite_officielle: r.qualite_officielle,
        conditions: r.cond ? { ...parse(r.cond), recu_le: r.cond_recu_le } : null,
        pollution_signalee: signalements,
        sessions_comptees: comptees.length, // base de pollution_signalee : dernières sessions hors démo
        dernieres_sessions: sessions,
      };
    },

    /** Dernières sessions (publiques), éventuellement d'un spot, d'un appareil ou d'une période (du/au inclus). */
    listSessions({ spot, limit = 20, appareil, du, au } = {}) {
      const where = [], args = [];
      if (spot) { where.push("s.spot_id = ?"); args.push(spot); }
      if (appareil) { where.push("s.appareil_id = ?"); args.push(appareil); }
      if (du) { where.push("s.date >= ?"); args.push(du); } // filtre AVANT le LIMIT : une période ancienne n'est pas coupée
      if (au) { where.push("s.date <= ?"); args.push(au); }
      const n = Math.min(Math.max(Number(limit) || 20, 1), 200);
      return db.prepare(`${SELECT_SESSION} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY s.date DESC, s.cree_le DESC LIMIT ${n}`)
        .all(...args).map(ficheItemPublic);
    },

    getSession: (id) => ficheItemPublic(db.prepare(`${SELECT_SESSION} WHERE s.id = ?`).get(id)),

    /** Fiche par identifiant complet ou par ses premiers caractères (8 au moins, écrans curl). null si ambigu. */
    trouverSession(debut) {
      const d = String(debut ?? "").toLowerCase();
      if (!/^[0-9a-f-]{8,36}$/.test(d)) return null;
      const rows = db.prepare("SELECT id FROM sessions WHERE id LIKE ? LIMIT 2").all(`${d}%`);
      return rows.length === 1 ? api.getSession(rows[0].id) : null;
    },

    /**
     * Crée une fiche. Idempotente par client_uuid : rejouer l'envoi (file hors ligne) renvoie la même
     * fiche sans doublon. Les entrées sont déjà validées (zod) par l'appelant.
     */
    createSession(input, opts) {
      return tx(() => api.creerDansTransaction(input, opts));
    },

    /** Corps de createSession, à appeler dans une transaction déjà ouverte. */
    creerDansTransaction(input, { source, statut, cree_le = null, avecConditions = true, compte_id = null }) {
      if (input.client_uuid) {
        const prev = db.prepare("SELECT id FROM sessions WHERE client_uuid = ?").get(input.client_uuid);
        if (prev) return { session: api.getSession(prev.id), cree: false };
      }
      const id = randomUUID();
      const cond = avecConditions ? db.prepare("SELECT donnees, recu_le FROM conditions_cache WHERE spot_id = ?").get(input.spot_id) : null;
      const f = input.frequentation ?? {};
      db.prepare(`INSERT INTO sessions (id, client_uuid, appareil_id, compte_id, pseudo, spot_id, date, heure_debut, heure_fin, duree_min,
          discipline, baigneurs, pratiquants, bateaux_peche, bateaux_loisir, bateaux_voile, produits, pollution, commentaire,
          conditions, source, statut, cree_le)
        VALUES ($id, $client_uuid, $appareil_id, $compte_id, $pseudo, $spot_id, $date, $heure_debut, $heure_fin, $duree_min,
          $discipline, $baigneurs, $pratiquants, $bateaux_peche, $bateaux_loisir, $bateaux_voile, $produits, $pollution, $commentaire,
          $conditions, $source, $statut, COALESCE($cree_le, datetime('now')))`).run({
        id, client_uuid: input.client_uuid ?? null, appareil_id: input.appareil_id ?? null, compte_id, pseudo: input.pseudo ?? null,
        spot_id: input.spot_id, date: input.date, heure_debut: input.heure_debut ?? null, heure_fin: input.heure_fin ?? null,
        duree_min: input.duree_min ?? null, discipline: input.discipline ?? null,
        baigneurs: f.baigneurs ?? null, pratiquants: f.pratiquants ?? null, bateaux_peche: f.bateaux_peche ?? null,
        bateaux_loisir: f.bateaux_loisir ?? null, bateaux_voile: f.bateaux_voile ?? null,
        produits: json(input.produits ?? []), pollution: json(input.pollution ?? {}), commentaire: input.commentaire ?? null,
        conditions: cond ? json({ ...parse(cond.donnees), recu_le: cond.recu_le }) : null,
        source, statut, cree_le,
      });
      return { session: api.getSession(id), cree: true };
    },

    /** Vrai si cet appareil a créé cette session (comparaison en temps constant). */
    estCreateur(sessionId, appareil) {
      const r = db.prepare("SELECT appareil_id FROM sessions WHERE id = ?").get(sessionId);
      if (!r?.appareil_id || !appareil) return false;
      const a = Buffer.from(r.appareil_id), b = Buffer.from(String(appareil));
      return a.length === b.length && timingSafeEqual(a, b);
    },

    /**
     * Le demandeur est-il propriétaire de la fiche ? Par son compte (cookie de session) ou par l'appareil qui
     * l'a créée (en-tête X-Appareil, comparaison en temps constant). Les fiches de démo n'ont ni l'un ni l'autre.
     */
    estProprietaire(sessionId, { compteId, appareil } = {}) {
      const r = db.prepare("SELECT compte_id FROM sessions WHERE id = ?").get(String(sessionId ?? ""));
      if (!r) return false;
      if (compteId && r.compte_id === compteId) return true;
      return api.estCreateur(sessionId, appareil);
    },

    /** Supprime une fiche et ses symptômes (supprimés explicitement, sans compter sur la cascade). */
    supprimerSession(id) {
      return tx(() => {
        db.prepare("DELETE FROM symptomes WHERE session_id = ?").run(String(id));
        return db.prepare("DELETE FROM sessions WHERE id = ?").run(String(id)).changes > 0;
      });
    },

    /** Relecture par l'équipe : la fiche passe à « verifiee ». Renvoie la fiche publique, ou null. */
    verifierSession(id) {
      const r = db.prepare("UPDATE sessions SET statut = 'verifiee' WHERE id = ? RETURNING id").get(String(id ?? ""));
      return r ? api.getSession(r.id) : null;
    },

    /**
     * Symptômes (RGPD art. 9) : table séparée, consentement horodaté. Remplace une déclaration précédente.
     * Clés de SYMPTOMES (surf-commun.js) ; « orl » est rangé dans la colonne historique « otite ».
     */
    declarerSymptomes(sessionId, { orl = false, otite = false, gastro = false, irritation = false, conjonctivite = false, autre = null }) {
      db.prepare(`INSERT INTO symptomes (session_id, consentement_le, otite, gastro, irritation, conjonctivite, autre)
          VALUES (?, datetime('now'), ?, ?, ?, ?, ?)
        ON CONFLICT(session_id) DO UPDATE SET consentement_le = excluded.consentement_le, otite = excluded.otite,
          gastro = excluded.gastro, irritation = excluded.irritation, conjonctivite = excluded.conjonctivite,
          autre = excluded.autre, declare_le = datetime('now')`)
        .run(sessionId, +(orl || otite), +gastro, +irritation, +conjonctivite, autre);
    },

    /**
     * Agrégats pour le tableau de bord : jamais de donnée individuelle, jamais de symptôme.
     * Comptées : les fiches vérifiées ET non vérifiées (inclut_non_verifiees: true, nombre dans non_verifiees).
     * Exclues : les fiches de démonstration, seulement dénombrées à part (demo).
     */
    stats() {
      const total = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(duree_min), 0) AS minutes,
          SUM(statut = 'non_verifiee') AS non_verifiees FROM sessions WHERE source != 'demo'`).get();
      const demo = db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE source = 'demo'").get().n;
      const parSpot = db.prepare(`SELECT sp.id, sp.nom, sp.ville, COUNT(s.id) AS sessions, COALESCE(SUM(s.duree_min), 0) AS minutes,
          SUM(json_extract(s.pollution, '$.dechets') = 1) AS dechets,
          SUM(json_extract(s.pollution, '$.eau_trouble') = 1) AS eau_trouble,
          SUM(json_extract(s.pollution, '$.odeur') = 1) AS odeur,
          SUM(json_extract(s.pollution, '$.mousse_ou_irisation') = 1) AS mousse_ou_irisation
        FROM spots sp JOIN sessions s ON s.spot_id = sp.id WHERE s.source != 'demo' GROUP BY sp.id ORDER BY sessions DESC`).all();
      const parMois = db.prepare(`SELECT substr(date, 1, 7) AS mois, COUNT(*) AS sessions, COALESCE(SUM(duree_min), 0) AS minutes
        FROM sessions WHERE source != 'demo' GROUP BY mois ORDER BY mois`).all();
      const num = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "bigint" ? Number(v) : v ?? 0]));
      return {
        sessions: total.n, heures_dans_l_eau: Math.round((total.minutes / 60) * 10) / 10, non_verifiees: Number(total.non_verifiees ?? 0),
        inclut_non_verifiees: true, // les agrégats comptent aussi les fiches non vérifiées (nombre ci-dessus)
        demo: Number(demo), // fiches de démonstration : exclues de tous les agrégats, seulement dénombrées ici
        par_spot: parSpot.map((r) => ({ ...num(r), heures: Math.round((r.minutes / 60) * 10) / 10 })),
        par_mois: parMois.map((r) => ({ ...num(r), heures: Math.round((r.minutes / 60) * 10) / 10 })),
      };
    },

    // ───────── Brouillons du MCP : preparer_session écrit, confirmer_session consomme (une seule fois) ─────────

    /** Brouillon valable 10 min. La fiche est déjà validée (zod) par l'appelant. */
    creerBrouillon(fiche) {
      db.prepare("DELETE FROM brouillons_mcp WHERE expire_le < datetime('now', '-1 day')").run(); // ménage
      const id = randomUUID();
      db.prepare("INSERT INTO brouillons_mcp (id, fiche, expire_le) VALUES (?, ?, datetime('now', '+10 minutes'))").run(id, json(fiche));
      return { id, expire_le: db.prepare("SELECT expire_le FROM brouillons_mcp WHERE id = ?").get(id).expire_le };
    },

    /**
     * Enregistre la fiche d'un brouillon, dans UNE transaction : le brouillon n'est marqué utilisé que si la
     * fiche est bien créée. valider(fiche) renvoie { fiche } ou { erreur } ; en cas d'erreur (ou d'exception),
     * rien n'est écrit et le brouillon reste utilisable jusqu'à son expiration.
     * Renvoie { session } ou { erreur: "introuvable" | message de valider }.
     */
    confirmerBrouillon(id, valider, opts) {
      try {
        return api._confirmer(id, valider, opts);
      } catch (e) {
        if (e.refus) return e.refus; // refus de valider : transaction annulée, brouillon intact
        throw e;
      }
    },
    _confirmer(id, valider, opts) {
      return tx(() => {
        const r = db.prepare(`UPDATE brouillons_mcp SET consomme = 1
          WHERE id = ? AND consomme = 0 AND expire_le > datetime('now') RETURNING fiche`).get(String(id ?? ""));
        if (!r) return { erreur: "introuvable" };
        const v = valider(parse(r.fiche));
        if (v.erreur) throw Object.assign(new Error(v.erreur), { refus: v });
        return { session: api.creerDansTransaction(v.fiche, opts).session };
      });
    },

    /**
     * Chiffres du rapport Surfrider sur une période : fiches vérifiées seulement (comme l'export),
     * jamais de symptôme ni de texte libre (rien qu'un modèle pourrait prendre pour une consigne).
     */
    bilanPeriode({ du, au, spots = [] } = {}) {
      const where = ["s.statut = 'verifiee'", "s.source != 'demo'"], args = [];
      if (du) { where.push("s.date >= ?"); args.push(du); }
      if (au) { where.push("s.date <= ?"); args.push(au); }
      if (spots.length) { where.push(`s.spot_id IN (${spots.map(() => "?").join(", ")})`); args.push(...spots); }
      const rows = db.prepare(`SELECT s.spot_id, sp.nom, sp.ville, sp.qualite_officielle, s.date, s.duree_min, s.produits, s.pollution
        FROM sessions s JOIN spots sp ON sp.id = s.spot_id WHERE ${where.join(" AND ")} ORDER BY s.date`).all(...args);
      const POLL = ["dechets", "eau_trouble", "odeur", "mousse_ou_irisation"];
      const vide = () => Object.fromEntries(POLL.map((k) => [k, 0]));
      const parSpot = new Map(), parMois = new Map(), produits = {}, pollution = vide();
      let minutes = 0;
      for (const r of rows) {
        const p = parse(r.pollution, {}), mois = r.date.slice(0, 7);
        const sp = parSpot.get(r.spot_id) ?? { id: r.spot_id, nom: r.nom, ville: r.ville, qualite_officielle: r.qualite_officielle, sessions: 0, minutes: 0, pollution: vide() };
        const mo = parMois.get(mois) ?? { mois, sessions: 0, minutes: 0, signalements: 0 };
        sp.sessions++; mo.sessions++;
        sp.minutes += r.duree_min ?? 0; mo.minutes += r.duree_min ?? 0; minutes += r.duree_min ?? 0;
        for (const k of POLL) if (p[k] === true) { sp.pollution[k]++; pollution[k]++; mo.signalements++; }
        for (const k of parse(r.produits, [])) produits[k] = (produits[k] ?? 0) + 1;
        parSpot.set(r.spot_id, sp); parMois.set(mois, mo);
      }
      const h = (m) => Math.round((m / 60) * 10) / 10;
      return {
        periode: { du: du ?? rows[0]?.date ?? null, au: au ?? rows.at(-1)?.date ?? null },
        sessions: rows.length,
        heures_dans_l_eau: h(minutes),
        pollution,
        produits,
        par_spot: [...parSpot.values()].map(({ minutes: m, ...s }) => ({ ...s, heures: h(m) })).sort((a, b) => b.sessions - a.sessions),
        par_mois: [...parMois.values()].map(({ minutes: m, ...s }) => ({ ...s, heures: h(m) })),
      };
    },

    /** Lignes de l'export Surfrider (admin) : symptômes inclus, fiches non vérifiées exclues par défaut, démo jamais. */
    exportRows({ inclureNonVerifiees = false } = {}) {
      return db.prepare(`SELECT s.id, s.date, s.heure_debut, s.heure_fin, s.duree_min, s.spot_id, sp.nom AS spot, sp.ville, s.pseudo,
          s.discipline, s.baigneurs, s.pratiquants, s.bateaux_peche, s.bateaux_loisir, s.bateaux_voile, s.produits, s.pollution,
          s.commentaire, s.source, s.statut, s.cree_le,
          sy.otite AS orl, sy.gastro, sy.irritation, sy.conjonctivite, sy.autre AS symptome_autre, sy.consentement_le
        FROM sessions s JOIN spots sp ON sp.id = s.spot_id LEFT JOIN symptomes sy ON sy.session_id = s.id
        WHERE s.source != 'demo' ${inclureNonVerifiees ? "" : "AND s.statut = 'verifiee'"} ORDER BY s.date, s.cree_le`).all();
    },
  };
  return api;
}

/**
 * Migrations idempotentes d'une base créée avec un schéma plus ancien (schema.sql ne fait que des
 * CREATE … IF NOT EXISTS). Les lignes existantes sont toujours gardées.
 *   1. CHECK de sessions.source sans 'demo' : reconstruction de la table (procédure SQLite : clés étrangères
 *      coupées, nouvelle table, copie, échange des noms, index recréés, contrôle des clés), en une transaction.
 *   2. Colonne symptomes.conjonctivite absente : ajoutée (0 par défaut).
 *   3. Colonne sessions.compte_id absente : ajoutée (NULL partout), avec son index.
 * Les tables comptes et sessions_connexion sont créées par schema.sql (IF NOT EXISTS), avant migrer().
 */
export function migrer(db) {
  const def = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'sessions'").get()?.sql ?? "";
  if (def && !def.includes("'demo'")) {
    const creer = /CREATE TABLE IF NOT EXISTS sessions \([\s\S]*?\n\);/.exec(SCHEMA)[0].replace("IF NOT EXISTS sessions", "sessions_migration");
    const index = SCHEMA.match(/CREATE INDEX IF NOT EXISTS sessions_[^;]+;/g) ?? [];
    db.exec("PRAGMA foreign_keys = OFF"); // sans effet dans une transaction : avant BEGIN, sinon DROP viderait symptomes
    try {
      db.exec("BEGIN IMMEDIATE");
      try {
        db.exec("DROP TABLE IF EXISTS sessions_migration");
        db.exec(creer);
        const nouvelles = new Set(db.prepare("PRAGMA table_info(sessions_migration)").all().map((c) => c.name));
        const cols = db.prepare("PRAGMA table_info(sessions)").all().map((c) => c.name).filter((c) => nouvelles.has(c)).map((c) => `"${c}"`).join(", ");
        db.exec(`INSERT INTO sessions_migration (${cols}) SELECT ${cols} FROM sessions`);
        db.exec("DROP TABLE sessions");
        db.exec("ALTER TABLE sessions_migration RENAME TO sessions");
        for (const i of index) db.exec(i);
        if (db.prepare("PRAGMA foreign_key_check").all().length) throw new Error("migration : clés étrangères incohérentes");
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    } finally {
      db.exec("PRAGMA foreign_keys = ON");
    }
  }
  // Comptes : la fiche garde le compte de son créateur (NULL pour toutes les fiches d'avant les comptes).
  // SQLite accepte une clé étrangère dans ADD COLUMN si la valeur par défaut est NULL : la base de prod (sans la
  // colonne) la reçoit sans reconstruction. Une base de développement créée par le lot 1 (colonne déjà là, sans
  // clé étrangère) n'est pas reconstruite pour si peu : le code (comptes/comptes.js) détache ou supprime
  // lui-même les fiches d'un compte supprimé, il ne compte jamais sur la clé étrangère.
  const colsSessions = db.prepare("PRAGMA table_info(sessions)").all().map((c) => c.name);
  if (!colsSessions.includes("compte_id")) db.exec("ALTER TABLE sessions ADD COLUMN compte_id TEXT REFERENCES comptes(id) ON DELETE SET NULL");
  db.exec("CREATE INDEX IF NOT EXISTS sessions_compte ON sessions (compte_id)");
  const colsSymptomes = db.prepare("PRAGMA table_info(symptomes)").all().map((c) => c.name);
  if (colsSymptomes.length && !colsSymptomes.includes("conjonctivite"))
    db.exec("ALTER TABLE symptomes ADD COLUMN conjonctivite INTEGER NOT NULL DEFAULT 0");
}

function seedSpots(db) {
  if (!fs.existsSync(SEED)) return;
  const { spots } = JSON.parse(fs.readFileSync(SEED, "utf8"));
  const up = db.prepare(`INSERT INTO spots (id, nom, ville, lat, lon, site_officiel, qualite_officielle)
      VALUES ($id, $nom, $ville, $lat, $lon, $site_officiel, $qualite_officielle)
    ON CONFLICT(id) DO UPDATE SET nom = excluded.nom, ville = excluded.ville, lat = excluded.lat, lon = excluded.lon,
      site_officiel = excluded.site_officiel, qualite_officielle = excluded.qualite_officielle`);
  for (const s of spots) up.run({ site_officiel: null, qualite_officielle: null, ...s });
}

/** CSV (séparateur « ; », guillemets échappés) pour l'export Surfrider, lisible dans Excel/LibreOffice. */
export function toCSV(rows) {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  const esc = (v) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    // Protection contre l'injection de formules dans un tableur.
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return [cols.join(";"), ...rows.map((r) => cols.map((c) => esc(r[c])).join(";"))].join("\n") + "\n";
}
