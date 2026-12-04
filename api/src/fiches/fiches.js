// /api/fiches : les données des sessions Surfrider. Jamais de modèle d'IA ici : réponses en
// quelques millisecondes, même quand les modèles sont indisponibles. Le web, curl et le MCP passent par
// les mêmes fonctions (db.js) et le même sérialiseur public (appareil_id et client_uuid ne sortent jamais).
//
//   GET  /spots?lat=&lon=              spots, triés par distance si une position est donnée
//   GET  /spots/:id                    un spot, ses conditions en cache, ses dernières sessions
//   GET  /sessions?spot=&limit=        dernières sessions (publiques)
//   GET  /sessions?appareil=<id>       « mes sessions » : en-tête X-Appareil égal à l'id demandé
//   GET  /sessions/:id                 une fiche
//   POST /sessions                     créer une fiche (zod strict), idempotente par client_uuid ;
//                                      « verifiee » seulement depuis le site (voir statutDeLaFiche) ;
//                                      compte_id renseigné si le cookie de session est valide (jamais curl ni MCP)
//   DELETE /sessions/:id               supprimer SA fiche (symptômes compris) : cookie du compte propriétaire,
//                                      ou X-Appareil de l'appareil créateur
//   POST /sessions/:id/symptomes       symptômes (RGPD art. 9) : X-Appareil du créateur + consentement
//   POST /sessions/:id/verifier        relecture : la fiche passe à « verifiee » (rôle admin)
//   GET  /stats                        agrégats du tableau de bord (fiches de démo à part)
//   GET  /export.csv                   export Surfrider, symptômes inclus, sans fiches de démo (rôle admin)
// (GET /admin/ping a disparu : /api/compte/moi donne le compte et son rôle.)
import fs from "node:fs";
import express from "express";
import { z } from "zod";
import { ACTIVITES, PRODUITS, toMin } from "../surf/surf-heuristiques.js";
import { toCSV } from "../commun/db.js";
import { guard, exigerRole, origineDuSite, jetonValide, isPublic, estTerminal, originesWeb } from "../commun/guard.js";

export { originesWeb }; // déplacée dans guard.js (anti-CSRF des comptes) ; gardée ici pour les anciens imports

// Messages d'erreur de zod en français, pour toutes les validations de l'API (web, curl, MCP).
z.config(z.locales.fr());

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "heure au format HH:MM");
const entier = (max) => z.number().int().min(0).max(max).nullable().optional();
const texte = (max) => z.string().trim().max(max).nullable().optional();
/** Pseudo : même règle pour le web, curl et le MCP (aucun caractère de contrôle). */
export const PSEUDO = z.string().trim().max(40, "40 caractères au plus").regex(/^[^\x00-\x1f\x7f-\x9f]*$/, "caractères de contrôle interdits");
export const APPAREIL = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "identifiant d'appareil invalide");

const aujourdhuiPlusUn = () => new Date(Date.now() + 36 * 3600_000).toISOString().slice(0, 10);

/** Fiche reçue du web ou de la PWA. strict() : un champ inconnu (dont tout champ de santé) est refusé. */
export const SessionInput = z
  .object({
    client_uuid: z.uuid().optional(),
    appareil_id: APPAREIL.optional(),
    pseudo: PSEUDO.nullable().optional(),
    spot_id: z.string().min(1).max(80),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date au format AAAA-MM-JJ")
      .refine((d) => !Number.isNaN(Date.parse(d)), "date invalide")
      .refine((d) => d <= aujourdhuiPlusUn(), "la date est dans le futur"),
    heure_debut: HHMM.nullable().optional(),
    heure_fin: HHMM.nullable().optional(),
    duree_min: z.number().int().min(1).max(600).nullable().optional(),
    discipline: z.enum(ACTIVITES).nullable().optional(),
    frequentation: z.object({
      baigneurs: entier(5000), pratiquants: entier(5000),
      bateaux_peche: entier(500), bateaux_loisir: entier(500), bateaux_voile: entier(500),
    }).strict().partial().optional(),
    produits: z.array(z.enum(PRODUITS)).max(10).optional(),
    pollution: z.object({
      dechets: z.boolean().nullable(), dechets_description: texte(200),
      eau_trouble: z.boolean().nullable(), odeur: z.boolean().nullable(),
      mousse_ou_irisation: z.boolean().nullable(), autre: texte(200),
    }).strict().partial().optional(),
    commentaire: texte(1000),
    source: z.enum(["web", "pwa"]).default("web"),
  })
  .strict()
  .refine((f) => !(f.heure_debut && f.heure_fin) || toMin(f.heure_fin) > toMin(f.heure_debut), {
    message: "l'heure de fin doit être après l'heure de début", path: ["heure_fin"],
  });

/**
 * Déclaration de symptômes : clés de SYMPTOMES (surf-commun.js) — orl, gastro, irritation, conjonctivite,
 * autre (texte, ou true pour « autre » sans précision). « otite » reste accepté (ancien nom de « orl »).
 */
export const SymptomesInput = z.object({
  consentement: z.literal(true, { error: "consentement explicite requis (RGPD art. 9)" }),
  orl: z.boolean().default(false),
  otite: z.boolean().optional(),
  gastro: z.boolean().default(false),
  irritation: z.boolean().default(false),
  conjonctivite: z.boolean().default(false),
  autre: z.union([z.boolean(), z.string().trim().max(200)]).nullable().optional()
    .transform((v) => (v === true ? "oui" : typeof v === "string" && v ? v : null)),
}).strict().transform(({ otite, ...s }) => ({ ...s, orl: s.orl || otite === true }));

/**
 * Statut d'une fiche reçue en JSON. « verifiee » seulement si le navigateur atteste un envoi depuis le site :
 * Sec-Fetch-Site « same-origin » ET Origin égale à l'adresse du site. Hors production, « same-site » est
 * admis aussi (Next sur localhost:3000, l'API sur un autre port). Tout le reste (curl, script, autre site)
 * reste « non_verifiee » jusqu'à relecture (POST /sessions/:id/verifier). Ces en-têtes se forgent : ce n'est
 * pas une authentification, seulement l'assurance qu'un envoi hors du site n'est jamais « vérifié » par défaut.
 */
export function statutDeLaFiche(req) {
  if (estTerminal(req)) return "non_verifiee";
  const sfs = req.get("sec-fetch-site");
  const okSfs = sfs === "same-origin" || (!isPublic() && sfs === "same-site");
  return okSfs && originesWeb().includes(req.get("origin")) ? "verifiee" : "non_verifiee";
}

/** Message d'erreur lisible à partir d'une erreur zod. */
export const erreurs = (e) => e.issues.map((i) => `${i.path.join(".") || "fiche"} : ${i.message}`);

/** Durée déduite des heures si elle manque (même règle que la fiche par récit). */
export function completerDuree(f) {
  if (!f.duree_min && f.heure_debut && f.heure_fin) f.duree_min = toMin(f.heure_fin) - toMin(f.heure_debut);
  return f;
}

export function fichesRouter(db, limits, { enregistrer = guard(limits.fiches) } = {}) {
  // Limite d'écriture jamais exemptée, même pour un appel signé. server.js passe la même instance
  // qu'à curl (POST /sessions) : un même compteur par IP pour toutes les voies d'écriture.
  const r = express.Router();

  r.get("/spots", (req, res) => {
    const lat = Number(req.query.lat), lon = Number(req.query.lon);
    res.json(db.listSpots(Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : {}));
  });

  r.get("/spots/:id", (req, res) => {
    const spot = db.getSpot(req.params.id);
    return spot ? res.json(spot) : res.status(404).json({ error: "Spot inconnu." });
  });

  r.get("/sessions", (req, res) => {
    if (req.query.appareil !== undefined) {
      // « Mes sessions » : il faut connaître l'identifiant ET l'envoyer dans l'en-tête (pas seulement l'URL).
      if (!APPAREIL.safeParse(req.query.appareil).success || !jetonValide(req.query.appareil, req.get("x-appareil")))
        return res.status(403).json({ error: "En-tête X-Appareil manquant ou différent." });
      return res.json(db.listSessions({ appareil: req.query.appareil, limit: req.query.limit ?? 100 }));
    }
    if (req.query.spot && !db.spotExiste(String(req.query.spot))) return res.status(404).json({ error: "Spot inconnu." });
    res.json(db.listSessions({ spot: req.query.spot ? String(req.query.spot) : undefined, limit: req.query.limit }));
  });

  r.get("/sessions/:id", (req, res) => {
    const s = db.getSession(req.params.id);
    return s ? res.json(s) : res.status(404).json({ error: "Fiche introuvable." });
  });

  r.post("/sessions", enregistrer, (req, res) => {
    const v = SessionInput.safeParse(req.body);
    if (!v.success) return res.status(400).json({ error: "Fiche invalide.", details: erreurs(v.error) });
    if (!db.spotExiste(v.data.spot_id)) return res.status(400).json({ error: "Spot inconnu.", spots: db.listSpots().map((s) => s.id) });
    const { source, ...fiche } = completerDuree(v.data);
    // Compte du créateur : seulement pour un navigateur connecté (cookie), jamais pour un jeton ou curl.
    const compte_id = req.authPar === "cookie" ? req.compte.id : null;
    const { session, cree } = db.createSession(fiche, { source, statut: statutDeLaFiche(req), compte_id });
    res.status(cree ? 201 : 200).json(session);
  });

  // Supprimer sa fiche : le compte propriétaire (cookie) ou l'appareil créateur (X-Appareil). Symptômes compris.
  r.delete("/sessions/:id", origineDuSite, (req, res) => {
    if (!db.getSession(req.params.id)) return res.status(404).json({ error: "Fiche introuvable." });
    const compteId = req.authPar === "cookie" ? req.compte.id : null;
    if (!db.estProprietaire(req.params.id, { compteId, appareil: req.get("x-appareil") }))
      return res.status(403).json({ error: "Seul l'auteur de la fiche peut la supprimer.", code: "pas_proprietaire" });
    db.supprimerSession(req.params.id);
    res.status(204).end();
  });

  // Relecture par l'équipe (/admin) : une fiche « non_verifiee » devient « verifiee ». Idempotent.
  r.post("/sessions/:id/verifier", exigerRole("admin"), (req, res) => {
    const s = db.verifierSession(req.params.id);
    return s ? res.json(s) : res.status(404).json({ error: "Fiche introuvable." });
  });

  r.post("/sessions/:id/symptomes", enregistrer, (req, res) => {
    if (!db.getSession(req.params.id)) return res.status(404).json({ error: "Fiche introuvable." });
    if (!db.estCreateur(req.params.id, req.get("x-appareil")))
      return res.status(403).json({ error: "Seul l'appareil qui a créé la fiche peut y déclarer des symptômes." });
    const v = SymptomesInput.safeParse(req.body);
    if (!v.success) return res.status(400).json({ error: "Déclaration invalide.", details: erreurs(v.error) });
    db.declarerSymptomes(req.params.id, v.data);
    res.status(204).end();
  });

  r.get("/stats", (req, res) => res.json(db.stats()));

  r.get("/export.csv", exigerRole("admin"), (req, res) => {
    const rows = db.exportRows({ inclureNonVerifiees: req.query.inclure === "non_verifiees" });
    res.attachment(`surfrider-sessions-${new Date().toISOString().slice(0, 10)}.csv`);
    res.type("text/csv; charset=utf-8").send("﻿" + toCSV(rows)); // BOM : accents corrects dans Excel
  });

  return r;
}

/** Horodatage ISO → format SQLite « AAAA-MM-JJ HH:MM:SS » (UTC), ou null s'il est absent ou invalide. */
const versSqlite = (iso) => {
  const d = typeof iso === "string" ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toISOString().replace("T", " ").slice(0, 19) : null;
};

/**
 * Fiches de démonstration (seed/sessions-demo.json, { _note, sessions: [...] }) chargées au démarrage.
 * Chaque objet a les champs du corps de POST /sessions, plus client_uuid (« demo-01 »…) et cree_le (ISO).
 * Validation par le même SessionInput que le web ; insertion idempotente sur client_uuid (rien n'est
 * réécrit si la fiche existe déjà) ; source « demo », statut « verifiee », sans instantané des conditions.
 * Un fichier absent ne fait rien ; une entrée invalide est ignorée (journal), jamais un arrêt du serveur.
 * Renvoie { inserees, deja_la, refusees }.
 */
export function chargerSessionsDemo(db, fichier) {
  const bilan = { inserees: 0, deja_la: 0, refusees: 0 };
  if (!fichier || !fs.existsSync(fichier)) return bilan;
  let liste;
  try {
    liste = JSON.parse(fs.readFileSync(fichier, "utf8"))?.sessions;
  } catch (e) {
    console.error("[surf-api] fiches de démo illisibles :", e.message);
    return bilan;
  }
  for (const e of Array.isArray(liste) ? liste : []) {
    // source, statut et appareil_id éventuels sont ignorés : une fiche de démo n'appartient à personne.
    const { client_uuid, cree_le, source, statut, appareil_id, ...corps } = e && typeof e === "object" ? e : {};
    const v = SessionInput.safeParse(corps);
    const refus = typeof client_uuid !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(client_uuid) ? "client_uuid manquant ou invalide"
      : !v.success ? erreurs(v.error).join(" ; ")
        : !db.spotExiste(v.data.spot_id) ? `spot inconnu (${v.data.spot_id})` : null;
    if (refus) {
      bilan.refusees++;
      console.error(`[surf-api] fiche de démo ${String(client_uuid ?? "?").slice(0, 64)} ignorée : ${refus}`);
      continue;
    }
    const { source: _s, ...fiche } = completerDuree(v.data);
    const { cree } = db.createSession({ ...fiche, client_uuid }, { source: "demo", statut: "verifiee", cree_le: versSqlite(cree_le), avecConditions: false });
    cree ? bilan.inserees++ : bilan.deja_la++;
  }
  return bilan;
}
