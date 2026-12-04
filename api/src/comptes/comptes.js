// Comptes : données (SQLite, tables comptes et sessions_connexion de commun/schema.sql), sessions de connexion,
// cookie surf_session, jetons personnels, historique d'un compte et compte admin initial.
// Aucune route ici (voir routes.js) ; le contrôle d'accès est dans commun/guard.js (identifier, exigerRole).
//
// Ce qui ne sort JAMAIS d'ici vers une réponse : mdp_hash, mdp_sel, jeton_hash, appareil_id, compte_id d'une fiche.
// Le seul sérialiseur d'un compte est comptePublic : { id, pseudo, role, cree_le }.
import { randomUUID } from "node:crypto";
import { ficheItemPublic } from "../commun/db.js";
import {
  hacherMotDePasseSync, verifierMotDePasseSync, nouveauJeton, nouveauJetonPersonnel, empreinte,
  FORMAT_JETON, FORMAT_JETON_PERSONNEL,
} from "./secrets.js";

export const ROLES = ["surfeur", "equipe", "admin"];
export const RANG = { surfeur: 1, equipe: 2, admin: 3 };
export const COOKIE = "surf_session";

/** Durée glissante d'une session : 30 jours pour un surfeur, 12 heures pour l'équipe et l'admin. */
export const dureeSessionMs = (role) => (role === "surfeur" ? 30 * 24 : 12) * 3600_000;
/** Une session n'est prolongée (écriture en base, nouveau cookie) qu'une fois par heure au plus. */
export const RENOUVELLEMENT_MS = 3600_000;

/** Pseudo d'un compte : 3 à 30 lettres, chiffres, « _ », « . » ou « - » (toutes langues). */
export const PSEUDO_COMPTE = /^[\p{L}\p{N}_.-]{3,30}$/u;
/** Clé d'unicité sans casse : « Léa », « LÉA » et « léa » sont le même pseudo. */
export const clePseudo = (pseudo) => String(pseudo).normalize("NFKC").toLowerCase();
export const normaliserPseudo = (pseudo) => String(pseudo).trim().normalize("NFC");

/** Le seul sérialiseur d'un compte. */
export const comptePublic = (row) => (row ? { id: row.id, pseudo: row.pseudo, role: row.role, cree_le: row.cree_le } : null);

/** Compte synthétique posé par le jeton maître (X-Surf-Admin) : admin, pour les scripts. Pas un vrai compte. */
export const COMPTE_MAITRE = Object.freeze({ id: "jeton-maitre", pseudo: "jeton maître", role: "admin", cree_le: null });

/** Date JS → format SQLite « AAAA-MM-JJ HH:MM:SS » (UTC), comme datetime('now'). */
export const versSqlite = (ms) => new Date(ms).toISOString().replace("T", " ").slice(0, 19);
const depuisSqlite = (s) => Date.parse(`${String(s).replace(" ", "T")}Z`);

const POLLUTIONS = ["dechets", "eau_trouble", "odeur", "mousse_ou_irisation"];
const SYMPTOMES = ["orl", "gastro", "irritation", "conjonctivite"];

/** Cookie de session : HttpOnly, SameSite=Lax, Path=/, Secure en production seulement (le dev est en http). */
export function poserCookie(res, jeton, maxAgeMs) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.append("Set-Cookie", `${COOKIE}=${jeton}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}${secure}`);
}
export function effacerCookie(res) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.append("Set-Cookie", `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`);
}

/** Valeur du cookie surf_session dans l'en-tête Cookie (sans dépendance), ou null. */
export function lireCookie(entete) {
  for (const morceau of String(entete ?? "").split(";")) {
    const i = morceau.indexOf("=");
    if (i > 0 && morceau.slice(0, i).trim() === COOKIE) {
      const v = morceau.slice(i + 1).trim();
      return FORMAT_JETON.test(v) ? v : null;
    }
  }
  return null;
}

/**
 * Données des comptes, sur la base ouverte par openDb() (commun/db.js).
 * maintenant() est réglable pour les tests d'expiration.
 */
export function creerComptes(base, { maintenant = () => Date.now() } = {}) {
  const db = base.db;
  const tx = (fn) => {
    db.exec("BEGIN IMMEDIATE");
    try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; }
  };
  const parId = (id) => db.prepare("SELECT * FROM comptes WHERE id = ?").get(String(id ?? ""));

  const store = {
    parId,
    parPseudo: (pseudo) => db.prepare("SELECT * FROM comptes WHERE pseudo_cle = ?").get(clePseudo(normaliserPseudo(pseudo))),

    /** Crée un compte. Renvoie la ligne, ou null si le pseudo est déjà pris (sans casse). */
    creer({ pseudo, hash, sel, role = "surfeur" }) {
      const p = normaliserPseudo(pseudo);
      const id = randomUUID();
      try {
        db.prepare("INSERT INTO comptes (id, pseudo, pseudo_cle, mdp_hash, mdp_sel, role) VALUES (?, ?, ?, ?, ?, ?)")
          .run(id, p, clePseudo(p), hash, sel, role);
      } catch (e) {
        if (/UNIQUE/.test(e.message)) return null;
        throw e;
      }
      return parId(id);
    },

    changerMotDePasse: (id, { hash, sel }) => db.prepare("UPDATE comptes SET mdp_hash = ?, mdp_sel = ? WHERE id = ?").run(hash, sel, id),

    /** Change le rôle. Redevenu surfeur, le compte perd son jeton personnel (réservé à l'équipe). */
    changerRole(id, role) {
      db.prepare(`UPDATE comptes SET role = ?, jeton_hash = CASE WHEN ? = 'surfeur' THEN NULL ELSE jeton_hash END,
          jeton_cree_le = CASE WHEN ? = 'surfeur' THEN NULL ELSE jeton_cree_le END WHERE id = ?`).run(role, role, role, id);
    },

    nombreAdmins: () => db.prepare("SELECT COUNT(*) AS n FROM comptes WHERE role = 'admin'").get().n,

    /** Comptes pour /admin/comptes, avec leur nombre de fiches. Jamais de hash ni de jeton. */
    lister() {
      return db.prepare(`SELECT c.id, c.pseudo, c.role, c.cree_le, c.derniere_connexion,
          (SELECT COUNT(*) FROM sessions s WHERE s.compte_id = c.id) AS fiches
        FROM comptes c ORDER BY c.cree_le, c.pseudo`).all().map((r) => ({ ...r, fiches: Number(r.fiches) }));
    },

    // ───────── Sessions de connexion ─────────

    /** Ouvre une session : renvoie le jeton (en clair une seule fois, pour le cookie) et sa durée. */
    ouvrirSession(compte, userAgent) {
      const jeton = nouveauJeton();
      const duree = dureeSessionMs(compte.role);
      const t = maintenant();
      db.prepare("DELETE FROM sessions_connexion WHERE expire_le <= ?").run(versSqlite(t)); // ménage
      db.prepare("INSERT INTO sessions_connexion (jeton_hash, compte_id, expire_le, cree_le, user_agent) VALUES (?, ?, ?, ?, ?)")
        .run(empreinte(jeton), compte.id, versSqlite(t + duree), versSqlite(t), userAgent ? String(userAgent).slice(0, 120) : null);
      db.prepare("UPDATE comptes SET derniere_connexion = ? WHERE id = ?").run(versSqlite(t), compte.id);
      return { jeton, dureeMs: duree };
    },

    /**
     * Session d'un cookie : { compte, jetonHash, prolongerMs? } ou null (inconnue ou expirée).
     * Durée glissante selon le rôle ACTUEL du compte ; la nouvelle échéance n'est écrite que si elle bouge
     * d'une heure au moins (prolongerMs est alors la durée à remettre dans le cookie).
     */
    lireSession(jeton) {
      if (!FORMAT_JETON.test(String(jeton ?? ""))) return null;
      const h = empreinte(jeton);
      const r = db.prepare(`SELECT c.*, sc.expire_le AS session_expire FROM sessions_connexion sc
        JOIN comptes c ON c.id = sc.compte_id WHERE sc.jeton_hash = ?`).get(h);
      if (!r) return null;
      const t = maintenant();
      const expire = depuisSqlite(r.session_expire);
      if (!(expire > t)) {
        db.prepare("DELETE FROM sessions_connexion WHERE jeton_hash = ?").run(h);
        return null;
      }
      const duree = dureeSessionMs(r.role);
      const voulue = t + duree;
      let prolongerMs;
      if (Math.abs(voulue - expire) >= RENOUVELLEMENT_MS) {
        db.prepare("UPDATE sessions_connexion SET expire_le = ? WHERE jeton_hash = ?").run(versSqlite(voulue), h);
        prolongerMs = duree;
      }
      return { compte: comptePublic(r), jetonHash: h, prolongerMs };
    },

    fermerSession: (jetonHash) => db.prepare("DELETE FROM sessions_connexion WHERE jeton_hash = ?").run(jetonHash),
    /** Ferme toutes les sessions du compte, sauf éventuellement celle de la requête en cours. */
    fermerSessions: (compteId, { sauf = null } = {}) =>
      db.prepare("DELETE FROM sessions_connexion WHERE compte_id = ? AND jeton_hash IS NOT ?").run(compteId, sauf).changes,

    // ───────── Jeton personnel (équipe, admin : curl -H "Authorization: Bearer …") ─────────

    parJetonPersonnel(jeton) {
      if (!FORMAT_JETON_PERSONNEL.test(String(jeton ?? ""))) return null;
      return comptePublic(db.prepare("SELECT * FROM comptes WHERE jeton_hash = ?").get(empreinte(jeton)));
    },
    /** Nouveau jeton personnel (remplace l'ancien) : renvoyé en clair UNE fois, stocké haché. */
    creerJetonPersonnel(compteId) {
      const jeton = nouveauJetonPersonnel();
      db.prepare("UPDATE comptes SET jeton_hash = ?, jeton_cree_le = ? WHERE id = ?").run(empreinte(jeton), versSqlite(maintenant()), compteId);
      return jeton;
    },
    supprimerJetonPersonnel: (compteId) => db.prepare("UPDATE comptes SET jeton_hash = NULL, jeton_cree_le = NULL WHERE id = ?").run(compteId),

    // ───────── Fiches d'un compte ─────────

    /**
     * Supprime un compte, ses sessions et son jeton. Ses fiches sont « anonymisees » (compte et appareil
     * effacés : plus personne ne peut les retrouver) ou « supprimees ». Les symptômes de ses fiches sont
     * supprimés dans les deux cas (donnée de santé liée à une personne). Tout est fait par le code, dans une
     * transaction, sans compter sur les clés étrangères (une base du lot 1 n'en a pas sur sessions.compte_id).
     */
    supprimerCompte(id, fiches = "anonymiser") {
      return tx(() => {
        db.prepare("DELETE FROM symptomes WHERE session_id IN (SELECT id FROM sessions WHERE compte_id = ?)").run(id);
        const n = fiches === "supprimer"
          ? db.prepare("DELETE FROM sessions WHERE compte_id = ?").run(id).changes
          : db.prepare("UPDATE sessions SET compte_id = NULL, appareil_id = NULL WHERE compte_id = ?").run(id).changes;
        db.prepare("DELETE FROM sessions_connexion WHERE compte_id = ?").run(id);
        db.prepare("DELETE FROM comptes WHERE id = ?").run(id);
        return n;
      });
    },

    /** Fiches créées par cet appareil sans compte : celles qu'on peut rattacher. */
    rattachables: (appareil) =>
      db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE appareil_id = ? AND compte_id IS NULL").get(String(appareil)).n,
    rattacher: (compteId, appareil) =>
      db.prepare("UPDATE sessions SET compte_id = ? WHERE appareil_id = ? AND compte_id IS NULL").run(compteId, String(appareil)).changes,

    /**
     * Historique d'un compte : ses fiches (publiques, plus ses propres symptômes s'il en a déclaré) et ses
     * statistiques personnelles (toutes ses fiches, même au-delà des 500 listées).
     */
    historique(compteId) {
      const rows = db.prepare(`SELECT s.*, sp.nom AS spot_nom, sp.ville AS spot_ville,
          sy.otite AS sy_orl, sy.gastro AS sy_gastro, sy.irritation AS sy_irritation, sy.conjonctivite AS sy_conjonctivite,
          sy.autre AS sy_autre, sy.declare_le AS sy_declare_le
        FROM sessions s JOIN spots sp ON sp.id = s.spot_id LEFT JOIN symptomes sy ON sy.session_id = s.id
        WHERE s.compte_id = ? ORDER BY s.date DESC, s.cree_le DESC LIMIT 500`).all(compteId);
      const fiches = rows.map((r) => ({
        ...ficheItemPublic(r),
        ...(r.sy_declare_le && {
          symptomes: {
            ...Object.fromEntries(SYMPTOMES.map((k) => [k, r[`sy_${k}`] === 1])),
            autre: r.sy_autre ?? null,
            declare_le: r.sy_declare_le,
          },
        }),
      }));
      const total = db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(duree_min), 0) AS minutes FROM sessions WHERE compte_id = ?").get(compteId);
      const spots = db.prepare(`SELECT sp.id, sp.nom, COUNT(*) AS sessions FROM sessions s JOIN spots sp ON sp.id = s.spot_id
        WHERE s.compte_id = ? GROUP BY sp.id ORDER BY sessions DESC, sp.nom`).all(compteId).map((r) => ({ ...r, sessions: Number(r.sessions) }));
      const pollutions = Object.fromEntries(POLLUTIONS.map((k) => [k, Number(db.prepare(
        `SELECT COUNT(*) AS n FROM sessions WHERE compte_id = ? AND json_extract(pollution, '$.${k}') = 1`).get(compteId).n)]));
      return { fiches, stats: { sessions: Number(total.n), minutes: Number(total.minutes), spots, pollutions } };
    },

    /**
     * Compte admin initial, au démarrage : SURF_ADMIN_PSEUDO (défaut admin-surfrider) + SURF_ADMIN_PASSWORD.
     * Créé s'il manque ; sinon remis admin, et son mot de passe remplacé s'il a changé (ses sessions sont alors
     * fermées). Sans mot de passe : refus de démarrer en production, simple avertissement ailleurs.
     * Renvoie « cree » | « mis_a_jour » | « inchange » | « absent ».
     */
    assurerAdminInitial({ pseudo = process.env.SURF_ADMIN_PSEUDO || "admin-surfrider", motDePasse = process.env.SURF_ADMIN_PASSWORD, journal = console } = {}) {
      const prod = process.env.NODE_ENV === "production";
      const probleme = !motDePasse ? "SURF_ADMIN_PASSWORD absent"
        : motDePasse.length < 10 || motDePasse.length > 200 ? "SURF_ADMIN_PASSWORD doit faire de 10 à 200 caractères"
          : !PSEUDO_COMPTE.test(normaliserPseudo(pseudo)) ? "SURF_ADMIN_PSEUDO invalide (3 à 30 lettres, chiffres, _ . -)" : null;
      if (probleme) {
        if (prod) throw new Error(`[surf-api] ${probleme} : compte admin initial impossible, arrêt.`);
        if (process.env.SURF_QUIET !== "1") journal.warn(`[surf-api] ${probleme} : pas de compte admin initial (hors production, on démarre quand même).`);
        return "absent";
      }
      const existant = store.parPseudo(pseudo);
      if (!existant) {
        store.creer({ pseudo, ...hacherMotDePasseSync(motDePasse), role: "admin" });
        if (process.env.SURF_QUIET !== "1") journal.log(`[surf-api] compte admin initial « ${normaliserPseudo(pseudo)} » créé.`);
        return "cree";
      }
      let etat = "inchange";
      if (existant.role !== "admin") { store.changerRole(existant.id, "admin"); etat = "mis_a_jour"; }
      if (!verifierMotDePasseSync(motDePasse, existant.mdp_sel, existant.mdp_hash)) {
        store.changerMotDePasse(existant.id, hacherMotDePasseSync(motDePasse));
        store.fermerSessions(existant.id);
        etat = "mis_a_jour";
      }
      if (etat !== "inchange" && process.env.SURF_QUIET !== "1") journal.log(`[surf-api] compte admin initial « ${existant.pseudo} » mis à jour.`);
      return etat;
    },
  };
  return store;
}
