// Export du rapport : JSON (machine) et Markdown (humain, lisible aussi dans un terminal).

export function toJSON(report) {
  return JSON.stringify(report, null, 2);
}

export function toMarkdown(r) {
  const R = r.results;
  const out = [];
  const p = (...l) => out.push(...l);
  const a = R.analyste;

  p(`# Rapport DocAgent — ${a?.titre ?? "document"}`, "");
  p(`_Généré le ${new Date(r.createdAt).toLocaleString("fr-FR")}_`, "");
  if (r.frugalite) p(`🔒 Données envoyées hors de la machine : **${r.frugalite.donnees_envoyees_hors_machine}** · ${r.frugalite.tokens_lus} tokens lus, ${r.frugalite.tokens_generes} générés · ${(r.frugalite.duree_totale_ms / 1000).toFixed(1)} s`, "");
  p("| Agent | Exécuté par | Durée | Tokens générés | Vitesse |", "|---|---|---|---|---|");
  for (const [id, run] of Object.entries(r.runs)) p(`| ${id} | ${run.mode === "ia" ? run.served_by?.join(", ") : `heuristique sans modèle (${run.reason})`} | ${run.ms} ms | ${run.tokens ?? "—"} | ${run.tokens_per_s ? `${run.tokens_per_s} tok/s` : "—"} |`);
  p("");

  if (R.synthese) {
    p("## Synthèse", "", `**En bref :** ${R.synthese.tldr}`, "", R.synthese.resume, "");
    R.synthese.points_cles.forEach((x) => p(`- ${x}`));
    p("");
  }
  if (a) {
    p("## Analyse", "", `- **Type :** ${a.type_document}`, `- **Langue :** ${a.langue}`, `- **Sujet :** ${a.sujet}`, `- **Public :** ${a.public_cible}`, `- **Ton :** ${a.ton}`, "");
    if (a.sections.length) { p("**Sections**", ""); a.sections.forEach((s) => p(`- ${s.titre}${s.resume ? ` — ${s.resume}` : ""}`)); p(""); }
  }
  if (R.coherence) {
    const c = R.coherence;
    const v = c.verification ?? {};
    p(`## Cohérence — ${c.score_coherence}/100`, "", `_Détecté par ${c.detecte_par}${v.statut === "vérifié" ? `, relu par ${v.par}` : v.raison ? ` (non vérifié : ${v.raison})` : ""} · score = ${c.methode}_`, "");
    if (!c.problemes.length) p("Aucun problème confirmé.");
    c.problemes.forEach((x) => p(`- **[${x.gravite}] ${x.type}**${x.verifie_par === "calcul" ? " 🧮 vérifié par calcul" : x.confirme ? " ✓ confirmé par 2 modèles" : ""} — ${x.explication}${x.extrait ? ` _« ${x.extrait} »_` : ""} → ${x.suggestion}${x.source ? ` (source : ${x.source})` : ""}`));
    if (c.ecartes?.length) {
      p("", `**Alertes écartées par le second modèle (${c.ecartes.length})**`, "");
      c.ecartes.forEach((x) => p(`- ~~${x.type} : ${x.explication}~~ — ${x.raison_ecart}`));
    }
    p("");
  }
  if (R.fiabilite) {
    const f = R.fiabilite;
    const deux = f.avis_independants === 2;
    p(`## Fiabilité — ${f.score_global}/100${f.incertitude_points != null ? ` ± ${f.incertitude_points}` : ""} (${f.verdict})`, "", `_Méthode : ${f.methode}_`, "");
    p(`| Critère | Poids | Note /10 |${deux ? f.modeles.map((m) => ` ${m} |`).join("") : ""} Justification |`, `|---|---|---|${deux ? "---|---|" : ""}---|`);
    f.criteres.forEach((c) => p(`| ${c.nom} | ${c.poids} | ${c.score}${c.ecart >= 3 ? " ⚠︎" : ""} |${deux ? f.modeles.map((m) => ` ${c.avis.find((a) => a.par === m)?.score ?? "—"} |`).join("") : ""} ${c.justification} |`));
    if (R.fiabilite.incertitudes.length) { p("", "**Incertitudes**", ""); R.fiabilite.incertitudes.forEach((x) => p(`- ${x}`)); }
    p("");
  }
  if (R.structureur) {
    const s = R.structureur;
    p("## Données extraites", "");
    if (s.champs.length) { p("| Clé | Valeur | Catégorie |", "|---|---|---|"); s.champs.forEach((c) => p(`| ${c.cle} | ${c.valeur} | ${c.categorie} |`)); p(""); }
    if (s.dates.length) { p("**Chronologie**", ""); s.dates.forEach((d) => p(`- ${d.date} : ${d.evenement}`)); p(""); }
    if (s.actions.length) { p("**Actions**", ""); s.actions.forEach((x) => p(`- [ ] ${x.action}${x.responsable ? ` — ${x.responsable}` : ""}${x.echeance ? ` (avant le ${x.echeance})` : ""}`)); p(""); }
  }
  if (R.correcteur) {
    p(`## Corrections (${R.correcteur.corrections.length}) — lisibilité ${r.stats.lisibilite_avant} → ${r.stats.lisibilite_apres ?? "?"}/100`, "");
    R.correcteur.corrections.forEach((c) => p(`- ~~${c.original}~~ → **${c.correction}** (${c.type} : ${c.explication})`));
    p("", "### Texte corrigé", "", R.correcteur.texte_corrige, "");
  }
  return out.join("\n");
}
