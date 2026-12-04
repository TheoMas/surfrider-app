// Rapports gardés en mémoire pour l'export (GET /api/ia/reports/:id/export) : analyses DocAgent,
// Info ou intox et rapports Surfrider. Suffisant pour la nuit : les plus anciens sont oubliés.
const reports = new Map();
const MAX_REPORTS = 200;

/** Garde un rapport déjà public (sans adresses internes). */
export function garderRapport(r) {
  reports.set(r.id, r);
  while (reports.size > MAX_REPORTS) reports.delete(reports.keys().next().value);
}

export const lireRapport = (id) => reports.get(id);
