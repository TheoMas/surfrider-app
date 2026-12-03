// /api/fiches : les données des sessions Surfrider. Jamais de modèle d'IA ici : réponses en
// quelques millisecondes, même quand terminator est éteint. Le web, curl et le MCP passent par
// les mêmes fonctions (db.js) et le même sérialiseur public (appareil_id et client_uuid ne sortent jamais).
//
//   GET  /spots?lat=&lon=              spots, triés par distance si une position est donnée
//   GET  /spots/:id                    un spot, ses conditions en cache, ses dernières sessions
//   GET  /sessions?spot=&limit=        dernières sessions (publiques)
//   GET  /sessions?appareil=<id>       « mes sessions » : en-tête X-Appareil égal à l'id demandé
//   GET  /sessions/:id                 une fiche
//   POST /sessions                     créer une fiche (zod strict), idempotente par client_uuid
//   POST /sessions/:id/symptomes       symptômes (RGPD art. 9) : X-Appareil du créateur + consentement
//   GET  /stats                        agrégats du tableau de bord
//   GET  /export.csv                   export Surfrider, symptômes inclus : jeton admin
import express from "express";
import { z } from "zod";
import { ACTIVITES, PRODUITS, toMin } from "./surf-heuristiques.js";
import { toCSV } from "./db.js";
import { guard, requireAdmin, jetonValide } from "./guard.js";

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "heure au format HH:MM");
const entier = (max) => z.number().int().min(0).max(max).nullable().optional();
const texte = (max) => z.string().trim().max(max).nullable().optional();
export const APPAREIL = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "identifiant d'appareil invalide");

const aujourdhuiPlusUn = () => new Date(Date.now() + 36 * 3600_000).toISOString().slice(0, 10);

/** Fiche reçue du web ou de la PWA. strict() : un champ inconnu (dont tout champ de santé) est refusé. */
export const SessionInput = z
  .object({
    client_uuid: z.uuid().optional(),
    appareil_id: APPAREIL.optional(),
    pseudo: texte(40),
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

export const SymptomesInput = z.object({
  consentement: z.literal(true, { error: "consentement explicite requis (RGPD art. 9)" }),
  otite: z.boolean().default(false),
  gastro: z.boolean().default(false),
  irritation: z.boolean().default(false),
  autre: texte(200),
}).strict();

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
    const { session, cree } = db.createSession(fiche, { source, statut: "verifiee" });
    res.status(cree ? 201 : 200).json(session);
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

  r.get("/export.csv", requireAdmin, (req, res) => {
    const rows = db.exportRows({ inclureNonVerifiees: req.query.inclure === "non_verifiees" });
    res.attachment(`surfrider-sessions-${new Date().toISOString().slice(0, 10)}.csv`);
    res.type("text/csv; charset=utf-8").send("﻿" + toCSV(rows)); // BOM : accents corrects dans Excel
  });

  return r;
}
