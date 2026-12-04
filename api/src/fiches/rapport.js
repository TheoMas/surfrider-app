// Rapport Surfrider généré à partir des fiches (POST /api/ia/rapport).
// Les chiffres viennent de la base, par calcul (db.bilanPeriode) : le modèle ne fait que les mettre en mots.
// Il ne reçoit que des agrégats, jamais un texte saisi par un utilisateur (commentaire, pseudo) ni un
// symptôme : rien qu'il puisse prendre pour une consigne, rien de personnel.
// Sans modèle disponible, le même rapport est rédigé par gabarit : le rapport se génère toujours.
import crypto from "node:crypto";
import { z } from "zod";
import { ask, withMetrics } from "../commun/llm.js";

const RedactionSchema = z.object({
  titre: z.string(),
  resume: z.string().describe("5 lignes au plus"),
  constats: z.array(z.string()).describe("faits tirés des chiffres, un par ligne"),
  recommandations: z.array(z.string()).describe("actions pour Surfrider, prudentes"),
});

const POLLUTION = { dechets: "déchets", eau_trouble: "eau trouble", odeur: "odeur", mousse_ou_irisation: "mousse ou irisation" };
const QUALITE_SAISON = "Les prélèvements officiels n'ont lieu qu'en saison balnéaire (mai à septembre) ; les fiches des surfeurs couvrent toute l'année.";

const SYSTEM =
  "Tu rédiges, pour Surfrider Foundation Europe, un rapport court sur la pratique des sports de glisse et la qualité de l'eau. " +
  "Tu ne disposes que des chiffres fournis : n'en invente aucun, ne généralise pas au-delà des spots et de la période. " +
  "Les signalements des surfeurs sont des observations, pas des mesures de qualité de l'eau : dis-le quand c'est utile. " +
  "Rédige en français simple, sans jargon.";

/** Rédaction sans modèle : mêmes chiffres, phrases par gabarit. */
export function redactionGabarit(b) {
  const p = b.periode.du && b.periode.au ? `du ${b.periode.du} au ${b.periode.au}` : "sur toute la période";
  if (!b.sessions) {
    return {
      titre: `Rapport Surfrider ${p}`,
      resume: `Aucune session vérifiée ${p} pour les spots choisis.`,
      constats: [],
      recommandations: ["Encourager les surfeurs à remplir une fiche après chaque session."],
    };
  }
  const signal = Object.entries(b.pollution).filter(([, n]) => n > 0).sort((x, y) => y[1] - x[1]);
  const top = b.par_spot[0];
  const repetes = b.par_spot.filter((s) => Object.values(s.pollution).some((n) => n > 1)).map((s) => s.nom);
  const constats = [
    `${b.sessions} session(s) vérifiée(s), ${b.heures_dans_l_eau} h passées dans l'eau.`,
    `Spot le plus fréquenté : ${top.nom} (${top.ville}), ${top.sessions} session(s).`,
    ...(signal.length
      ? [`Signalements de pollution : ${signal.map(([k, n]) => `${POLLUTION[k]} (${n})`).join(", ")}.`]
      : ["Aucun signalement de pollution sur la période."]),
    ...b.par_spot.filter((s) => s.qualite_officielle && Object.values(s.pollution).some((n) => n > 0))
      .map((s) => `${s.nom} : classement officiel « ${s.qualite_officielle} », mais ${Object.values(s.pollution).reduce((a, n) => a + n, 0)} signalement(s) de surfeurs.`),
  ];
  return {
    titre: `Rapport Surfrider ${p}`,
    resume: `${b.sessions} session(s) sur ${b.par_spot.length} spot(s) ${p}. ${signal.length ? "Des pollutions ont été signalées." : "Aucune pollution signalée."} ${QUALITE_SAISON}`,
    constats,
    recommandations: [
      ...(repetes.length ? [`Faire vérifier les spots aux signalements répétés : ${repetes.join(", ")}.`] : []),
      ...(signal.length && !repetes.length ? ["Suivre les spots où une pollution a été signalée, pour voir si elle se répète."] : []),
      "Continuer la collecte hors saison balnéaire, quand les contrôles officiels s'arrêtent.",
    ],
  };
}

/**
 * @param {ReturnType<import("../commun/db.js").openDb>} db
 * @param {{ du?: string, au?: string, spots?: string[], signal?: AbortSignal }} opts
 */
export async function genererRapport(db, { du, au, spots = [], signal } = {}) {
  const t0 = Date.now();
  const bilan = db.bilanPeriode({ du, au, spots });
  let redaction, mode = "ia", reason = null, metrics = null;
  if (!bilan.sessions) {
    redaction = redactionGabarit(bilan);
    mode = "gabarit";
    reason = "aucune session sur la période";
  } else {
    try {
      const r = await withMetrics("synthese", () => ask({
        system: SYSTEM,
        prompt: `Contexte : ${QUALITE_SAISON}\nChiffres (calculés sur les fiches vérifiées) :\n${JSON.stringify(bilan)}`,
        schema: RedactionSchema,
      }), signal);
      redaction = r.result.data;
      metrics = r.metrics;
    } catch (e) {
      redaction = redactionGabarit(bilan);
      mode = "dégradé";
      reason = e.message;
    }
  }
  return {
    type: "rapport", // exporté par GET /api/ia/reports/:id/export (rapportMarkdown), sans nouvel appel au modèle
    id: crypto.randomUUID(),
    cree_le: new Date().toISOString(),
    date_locale: new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }), // AAAA-MM-JJ à Paris
    filtres: { du: du ?? null, au: au ?? null, spots },
    chiffres: bilan,
    ...redaction,
    avertissement: "Les signalements des surfeurs sont des observations, pas des analyses d'eau. Fiches non vérifiées (curl) exclues.",
    run: { mode, reason, ms: Date.now() - t0, served_by: metrics?.served_by ?? [], tokens: metrics?.output_tokens ?? null, hosts: metrics?.hosts },
  };
}

/** Export Markdown du rapport. */
export function rapportMarkdown(r) {
  const c = r.chiffres;
  const lignes = [
    `# ${r.titre}`,
    "",
    `_Généré le ${r.date_locale} à partir de ${c.sessions} fiche(s) vérifiée(s). ${r.run.mode === "ia" ? "Rédaction : modèle local." : "Rédaction automatique sans modèle."}_`,
    "",
    "## Résumé",
    "",
    r.resume,
    "",
    "## Constats",
    "",
    ...(r.constats.length ? r.constats.map((x) => `- ${x}`) : ["- Aucun."]),
    "",
    "## Recommandations",
    "",
    ...r.recommandations.map((x) => `- ${x}`),
    "",
    "## Chiffres par spot",
    "",
    "| Spot | Ville | Sessions | Heures | Déchets | Eau trouble | Odeur | Mousse | Qualité officielle |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...c.par_spot.map((s) => `| ${s.nom} | ${s.ville} | ${s.sessions} | ${s.heures} | ${s.pollution.dechets} | ${s.pollution.eau_trouble} | ${s.pollution.odeur} | ${s.pollution.mousse_ou_irisation} | ${s.qualite_officielle ?? "—"} |`),
    "",
    "## Par mois",
    "",
    "| Mois | Sessions | Heures | Signalements |",
    "| --- | --- | --- | --- |",
    ...c.par_mois.map((m) => `| ${m.mois} | ${m.sessions} | ${m.heures} | ${m.signalements} |`),
    "",
    `> ${r.avertissement}`,
    "",
  ];
  return lignes.join("\n");
}
