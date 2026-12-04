// Routes du domaine fiches :
//   /api/fiches/…        données des sessions (SQLite, jamais de modèle) → fichesRouter, dans fiches.js
//   POST /api/ia/rapport { du?|depuis?, au?, spots?, format? } → rapport Surfrider depuis les fiches vérifiées
//                        (JSON, ou Markdown si format "md") : rôle équipe ou admin
import express from "express";
import { z } from "zod";
import { genererRapport, rapportMarkdown } from "./rapport.js";
import { erreurs } from "./fiches.js";
import { garderRapport } from "../documents/rapports.js";
import { exigerRole, publicFiche, annulable } from "../commun/guard.js";

export { fichesRouter } from "./fiches.js";

// « depuis » : synonyme de « du » (mois AAAA-MM accepté), envoyé par le tableau de bord /admin du front.
// « format: "md" » : la réponse est le Markdown de CE rapport (gardé aussi pour /api/ia/reports/:id/export).
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date au format AAAA-MM-JJ");
const RapportInput = z.object({
  du: DATE.optional(),
  depuis: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/, "mois AAAA-MM ou date AAAA-MM-JJ")
    .transform((d) => (d.length === 7 ? `${d}-01` : d)).optional(), // <input type="month"> : 1er du mois
  au: DATE.optional(),
  spots: z.array(z.string().max(80)).max(50).optional(),
  format: z.enum(["json", "md"]).optional(),
}).strict()
  .refine((r) => !(r.du && r.depuis) || r.du === r.depuis, { message: "« du » et « depuis » se contredisent", path: ["depuis"] })
  .transform(({ depuis, du, ...r }) => ({ ...r, du: du ?? depuis }))
  .refine((r) => !(r.du && r.au) || r.du <= r.au, { message: "« du » doit précéder « au »", path: ["au"] });

/** Rapport Surfrider : chiffres calculés sur les fiches vérifiées, rédaction par le modèle (ou par gabarit). Monté sous /api/ia. */
export function rapportRouter({ db, limite }) {
  const r = express.Router();
  r.post("/rapport", exigerRole("equipe"), limite, async (req, res) => {
    const v = RapportInput.safeParse(req.body && typeof req.body === "object" ? req.body : {});
    if (!v.success) return res.status(400).json({ error: "Demande invalide.", details: erreurs(v.error) });
    const inconnus = (v.data.spots ?? []).filter((id) => !db.spotExiste(id));
    if (inconnus.length) return res.status(400).json({ error: "Spot inconnu.", details: inconnus });
    const { format, ...filtres } = v.data;
    const rapport = publicFiche(await genererRapport(db, { ...filtres, signal: annulable(res) }));
    garderRapport(rapport); // l'export reprend CE rapport, sans le régénérer
    if (format === "md") return res.set("X-Rapport-Id", rapport.id).type("text/markdown; charset=utf-8").send(rapportMarkdown(rapport));
    res.json(rapport);
  });
  return r;
}
