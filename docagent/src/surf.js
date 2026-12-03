// Sujet Nuit de l'Info (Surfrider) : transformer le récit libre d'une session de surf
// (« 2 h aux Cavaliers ce matin, eau trouble, des sacs plastique, j'avais de la crème solaire »)
// en fiche structurée selon les données suivies par Surfrider, puis :
//   - compléter et vérifier par calcul (durée, heures, dates relatives, valeurs impossibles) ;
//   - lister les champs manquants avec une question de relance pour chacun ;
//   - signaler les données de santé (symptômes) : données sensibles au sens du RGPD (art. 9).
// Extraction par le modèle local si disponible, sinon par heuristiques : la fiche se remplit toujours.
import { z } from "zod";
import { ask, withMetrics } from "./llm.js";
import {
  ACTIVITES, PRODUITS, SYMPTOMES, JOURS, toMin, heuristicFiche, checkFiche, missingFields, mergeFiche, completerVides, DONNEES_SENSIBLES,
} from "./surf-heuristiques.js";

// Les heuristiques vivent dans un module pur (importable par le navigateur) ; on les réexporte ici.
export * from "./surf-heuristiques.js";

const n = () => z.number().nullable();
const b = () => z.boolean().nullable();
const s = () => z.string().nullable();

export const FicheSchema = z.object({
  ville: s(),
  spot: s().describe("nom du spot / de la plage"),
  waterman: s().describe("prénom ou nom du pratiquant s'il est donné"),
  activite: z.enum(ACTIVITES).nullable(),
  date: s().describe("AAAA-MM-JJ ; résoudre « aujourd'hui », « hier »… avec la date de référence"),
  heure_debut: s().describe("HH:MM"),
  heure_fin: s().describe("HH:MM"),
  duree_minutes: n(),
  frequentation: z.object({ baigneurs: n(), pratiquants: n(), bateaux_peche: n(), bateaux_loisir: n(), bateaux_voile: n() }),
  produits: z.array(z.enum(PRODUITS)).describe("produits utilisés dans la journée par le pratiquant ; [\"aucun\"] s'il dit n'avoir rien utilisé, [] si le récit n'en parle pas"),
  pollution: z.object({
    dechets: b(), dechets_description: s(), eau_trouble: b(), odeur: b(), mousse_ou_irisation: b(), autre: s(),
  }),
  symptomes: z.array(z.enum(SYMPTOMES)).describe("symptômes ressentis après la session"),
  conditions: z.object({ houle: s(), vent: s(), maree: s(), meteo: s() }),
  remarques: s(),
});

// ───────────────────────── Point d'entrée ─────────────────────────

const SYSTEM =
  "Tu aides Surfrider Foundation à collecter des données sur la pratique des sports de glisse et la qualité de l'eau. " +
  "À partir du récit libre d'un pratiquant, remplis la fiche de session. N'invente rien : mets null (ou une liste vide) " +
  "pour toute information absente du récit. Les nombres approximatifs (« une dizaine ») deviennent un entier (10). " +
  "Les produits sont ceux que le pratiquant a utilisés dans la journée. Les symptômes sont ceux ressentis après la session.";

/**
 * Récit libre → fiche Surfrider.
 * @param {{ text: string, aujourdhui?: string, fichePrecedente?: object }} input
 *   aujourdhui : date de référence AAAA-MM-JJ (pour « ce matin », « hier »…) ; par défaut la date du jour.
 *   fichePrecedente : fiche déjà remplie, complétée par `text` (réponse à une relance).
 */
export async function remplirFiche({ text, aujourdhui, fichePrecedente, signal }) {
  const ref = aujourdhui || new Date().toISOString().slice(0, 10);
  const t0 = Date.now();
  let fiche, mode = "ia", reason = null, metrics = null;
  try {
    const r = await withMetrics(
      "structureur",
      () =>
        ask({
          system: SYSTEM,
          prompt:
            `Date de référence (aujourd'hui) : ${ref} (${JOURS[new Date(`${ref}T12:00:00Z`).getUTCDay()]}).\n` +
            (fichePrecedente ? `Fiche déjà remplie (à compléter, ne renvoie que ce que le nouveau message apporte ou corrige) :\n${JSON.stringify(fichePrecedente)}\n` : "") +
            `<recit>\n${text}\n</recit>`,
          schema: FicheSchema,
        }),
      signal
    );
    fiche = r.result.data;
    metrics = r.metrics;
    // Le calcul fait foi pour les dates et les heures quand le texte les donne explicitement.
    // et une valeur du modèle au mauvais format est rejetée.
    const h = heuristicFiche(text, ref);
    if (h.date) fiche.date = h.date;
    else if (fiche.date && !/^\d{4}-\d{2}-\d{2}$/.test(fiche.date)) fiche.date = null;
    for (const k of ["heure_debut", "heure_fin"]) {
      if (h[k]) fiche[k] = h[k];
      else if (fiche[k] && toMin(fiche[k]) === null) fiche[k] = null;
    }
    if (h.duree_minutes) fiche.duree_minutes = h.duree_minutes;
    // Un modèle laisse parfois vide ce que le texte dit clairement (« à Anglet ») : les heuristiques comblent.
    fiche = completerVides(fiche, h);
  } catch (e) {
    fiche = heuristicFiche(text, ref);
    mode = "dégradé";
    reason = e.message;
  }
  fiche = mergeFiche(fichePrecedente, fiche);
  const anomalies = checkFiche(fiche, ref);
  return {
    fiche,
    manquants: missingFields(fiche),
    anomalies,
    donnees_sensibles: fiche.symptomes.length
      ? DONNEES_SENSIBLES
      : null,
    run: { mode, reason, ms: Date.now() - t0, served_by: metrics?.served_by ?? [], tokens: metrics?.output_tokens ?? null },
  };
}
