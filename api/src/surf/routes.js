// Sujet Surfrider : récit libre d'une session → fiche structurée + questions de relance.
//   POST /api/ia/surf/session { text, aujourdhui?, fichePrecedente? } — n'enregistre rien : le front affiche,
//   l'utilisateur valide, puis POST /api/fiches/sessions.
//   Corps validé par SurfSessionInput (zod strict) : aujourdhui = vraie date, fichePrecedente partielle et
//   bornée (4 ko de JSON), placée dans <fiche_precedente>, sans ses symptômes, dans le prompt.
import express from "express";
import { remplirFiche, SurfSessionInput } from "./surf.js";
import { publicFiche, annulable } from "../commun/guard.js";
import { erreurs } from "../fiches/fiches.js";

/** Monté sous /api/ia. */
export function surfRouter({ db, limite }) {
  const r = express.Router();
  r.post("/surf/session", limite, async (req, res) => {
    const corps = typeof req.body === "string" ? { text: req.body } : req.body && typeof req.body === "object" ? req.body : {};
    if (typeof corps.text !== "string" || !corps.text.trim()) return res.status(400).json({ error: "Champ « text » vide." });
    if (corps.text.length > 5000) return res.status(413).json({ error: "Récit trop long (max 5000 caractères)." });
    const v = SurfSessionInput.safeParse(corps);
    if (!v.success) return res.status(400).json({ error: "Demande invalide.", details: erreurs(v.error) });
    // Les spots connus vont au modèle : un récit en arabe ou en anglais retrouve le nom officiel du spot.
    const spots = db.listSpots().map(({ nom, ville }) => ({ nom, ville }));
    res.json(publicFiche(await remplirFiche({ ...v.data, spots, signal: annulable(res) })));
  });
  return r;
}
