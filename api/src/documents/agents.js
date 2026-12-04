// Les agents de DocAgent. Chacun a :
//  - ai(ctx)       : version LLM, sortie validée par un schéma zod
//  - fallback(ctx) : version heuristique sans IA (mode dégradé / hors ligne)
// ctx = { text, analysis?, corrected?, knowledge? }
import { z } from "zod";
import { ask, askStructured, aiStatus } from "../commun/llm.js";
import { sentences, paragraphs, readability, tokenize, DATE_RE } from "./text.js";
import { runChecks, mergeFindings } from "./checks.js";

const BASE =
  "Tu fais partie de DocAgent, un assistant documentaire multi-agents intégré à une application web. " +
  "Réponds en français, de façon factuelle. N'invente aucune information absente du document.";

const doc = (text) => `<document>\n${text}\n</document>`;

// ───────────────────────── 1. Analyste ─────────────────────────
const AnalysisSchema = z.object({
  titre: z.string(),
  type_document: z.string().describe("ex. compte rendu, rapport, formulaire, fiche produit, article…"),
  langue: z.string(),
  sujet: z.string().describe("une phrase"),
  public_cible: z.string(),
  ton: z.string(),
  sections: z.array(z.object({ titre: z.string(), resume: z.string() })),
  entites: z.array(z.object({ type: z.string().describe("personne, organisation, lieu, date, montant…"), valeur: z.string() })),
});

export const analyste = {
  id: "analyste",
  label: "Analyste",
  description: "Comprend la structure et le sens du document",
  ai: ({ text }) =>
    askStructured({
      system: `${BASE} Ton rôle : analyser la structure et le sens du document.`,
      prompt: doc(text),
      schema: AnalysisSchema,
    }),
  fallback: ({ text }) => {
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    const headings = lines.filter((l) => /^#{1,6}\s/.test(l) || (l.length < 60 && /:$/.test(l)));
    const fr = (text.match(/\b(le|la|les|et|des|est)\b/gi) || []).length;
    const en = (text.match(/\b(the|and|is|of|to)\b/gi) || []).length;
    return {
      titre: (lines[0] || "Sans titre").replace(/^#+\s*/, ""),
      type_document: "inconnu (analyse sans IA)",
      langue: fr >= en ? "français" : "anglais",
      sujet: sentences(text)[0] || "",
      public_cible: "inconnu",
      ton: "inconnu",
      sections: headings.map((h) => ({ titre: h.replace(/^#+\s*|:$/g, ""), resume: "" })),
      entites: [
        ...[...text.matchAll(DATE_RE)].map((m) => ({ type: "date", valeur: m[0] })),
        ...[...text.matchAll(/[\w.+-]+@[\w-]+\.[\w.]+/g)].map((m) => ({ type: "email", valeur: m[0] })),
        ...[...text.matchAll(/\b\d[\d\s,.]*\s?(?:€|%|euros?)/g)].map((m) => ({ type: "montant", valeur: m[0].trim() })),
      ],
    };
  },
};

// ───────────────────────── 2. Correcteur ─────────────────────────
const CorrectionSchema = z.object({
  texte_corrige: z.string().describe("le document entier, corrigé, simplifié si utile, même structure"),
  corrections: z.array(
    z.object({
      original: z.string(),
      correction: z.string(),
      type: z.enum(["orthographe", "grammaire", "ponctuation", "style", "simplification"]),
      explication: z.string(),
    })
  ),
});

const TYPOS = { "language": "langage", "apeller": "appeler", "dévelopement": "développement", "developement": "développement", "quelque soit": "quel que soit", "malgré que": "bien que", "au jour d'aujourd'hui": "aujourd'hui", "parmis": "parmi", "language de programmation": "langage de programmation" };

export const correcteur = {
  id: "correcteur",
  label: "Correcteur",
  description: "Corrige, reformule et simplifie",
  ai: ({ text, analysis }) =>
    askStructured({
      system:
        `${BASE} Ton rôle : corriger l'orthographe, la grammaire et la ponctuation, puis simplifier les phrases trop longues ` +
        `sans changer le sens. Garde la structure (titres, listes). Liste chaque modification.`,
      prompt: `Type de document : ${analysis?.type_document ?? "inconnu"}. Public : ${analysis?.public_cible ?? "inconnu"}.\n${doc(text)}`,
      schema: CorrectionSchema,
    }),
  fallback: ({ text }) => {
    const corrections = [];
    let out = text;
    const apply = (re, fn, type, explication) => {
      out = out.replace(re, (...m) => {
        const rep = fn(...m);
        if (rep !== m[0]) corrections.push({ original: m[0], correction: rep, type, explication });
        return rep;
      });
    };
    for (const [bad, good] of Object.entries(TYPOS)) {
      apply(new RegExp(`\\b${bad}\\b`, "gi"), () => good, "orthographe", "Faute courante");
    }
    apply(/\b(\p{L}+) \1\b/giu, (m, w) => w, "grammaire", "Mot répété");
    apply(/ {2,}/g, () => " ", "ponctuation", "Espaces multiples");
    apply(/ +([,.])/g, (m, p) => p, "ponctuation", "Pas d'espace avant une virgule ou un point");
    apply(/([.!?]) +([a-zà-ÿ])/g, (m, p, l) => `${p} ${l.toUpperCase()}`, "grammaire", "Majuscule en début de phrase");
    return { texte_corrige: out, corrections };
  },
};

// ───────────────────────── 3. Cohérence (+ RAG) ─────────────────────────
const CoherenceSchema = z.object({
  score_coherence: z.number().describe("0 à 100"),
  problemes: z.array(
    z.object({
      type: z.enum(["contradiction", "information_manquante", "incoherence", "ambiguite", "conflit_base"]),
      gravite: z.enum(["faible", "moyenne", "haute"]),
      extrait: z.string().describe("citation exacte du document"),
      explication: z.string(),
      suggestion: z.string(),
      source: z.string().nullable().describe("id du passage de la base de connaissances concerné, sinon null"),
    })
  ),
});

// Vérification croisée : un second modèle, d'une autre famille, relit chaque alerte.
const VerificationSchema = z.object({
  verdicts: z.array(
    z.object({
      numero: z.number().describe("numéro de l'alerte vérifiée"),
      confirme: z.boolean().describe("true si le problème est réellement présent dans le document"),
      commentaire: z.string(),
    })
  ),
});

const kbBlockOf = (knowledge) =>
  `<base_de_connaissances>\n${(knowledge || []).map((k) => `[${k.id}] ${k.text}`).join("\n\n") || "(vide)"}\n</base_de_connaissances>\n`;

/**
 * Relecture par un second modèle : pour chaque alerte, confirme ou écarte.
 * Renvoie { verdicts: (verdict|undefined)[] alignés sur `alertes`, by }.
 * Exporté pour le benchmark du rôle « relecteur ».
 */
export async function verifierAlertes({ text, knowledge, alertes, avoid }) {
  const second = await ask({
    route: "verification",
    avoid,
    system:
      `${BASE} Tu es relecteur. Un autre modèle a signalé des problèmes de cohérence dans le document. ` +
      `Pour chaque alerte, vérifie dans le document (et la base de connaissances) si le problème est réellement présent. ` +
      `Sois exigeant : une alerte non justifiée par le texte, exagérée ou mal comprise doit être écartée (confirme=false).`,
    prompt: `${kbBlockOf(knowledge)}${doc(text)}\n<alertes>\n${alertes.map((p, i) => `${i + 1}. [${p.type}] « ${p.extrait} » : ${p.explication}`).join("\n")}\n</alertes>`,
    schema: VerificationSchema,
  });
  const v = second.data.verdicts;
  return { by: second.by, verdicts: alertes.map((_, i) => v.find((x) => x.numero === i + 1) ?? v[i]) };
}

const PENALITE = { haute: 20, moyenne: 10, faible: 5 };
// Score explicable : 100 moins une pénalité par problème selon sa gravité.
const scoreCoherence = (problemes) => Math.max(0, 100 - problemes.reduce((s, p) => s + (PENALITE[p.gravite] ?? 10), 0));

export const coherence = {
  id: "coherence",
  label: "Cohérence",
  description: "Détecte contradictions, oublis et conflits avec la base de connaissances, puis fait vérifier par un 2e modèle",
  ai: async ({ text, analysis, knowledge }) => {
    const kbBlock = kbBlockOf(knowledge);
    const first = await ask({
      system:
        `${BASE} Ton rôle : vérifier la cohérence. Repère les contradictions internes, les informations manquantes ` +
        `attendues pour ce type de document, les incohérences (dates, chiffres, totaux) et les ambiguïtés. ` +
        `Compare aussi avec les passages de la base de connaissances fournis (type "conflit_base", cite leur id). ` +
        `Ne signale que des problèmes réels, avec une citation exacte.`,
      prompt: `Type de document : ${analysis?.type_document ?? "inconnu"}.\n${kbBlock}${doc(text)}`,
      schema: CoherenceSchema,
    });
    // Constats calculés (dates, montants, horaires) : certains, ils ne passent pas par le relecteur.
    // Les alertes du modèle qui disent la même chose sont retirées.
    const sures = mergeFindings(runChecks(text), []);
    const detectes = mergeFindings(runChecks(text), first.data.problemes).filter((p) => p.verifie_par !== "calcul");
    const out = {
      detecte_par: first.by, verification: null, ecartes: [],
      problemes: [...sures, ...detectes.map((p) => ({ ...p, confirme: null, commentaire_relecteur: null }))],
    };
    if (!detectes.length) {
      out.verification = { statut: "rien à vérifier" };
    } else {
      try {
        const second = await verifierAlertes({ text, knowledge, alertes: detectes, avoid: first.by });
        const verdicts = second.verdicts;
        out.verification = { statut: "vérifié", par: second.by };
        out.problemes = [...sures];
        detectes.forEach((p, i) => {
          const v = verdicts[i];
          if (v && !v.confirme) out.ecartes.push({ ...p, raison_ecart: v.commentaire });
          else out.problemes.push({ ...p, confirme: v ? true : null, commentaire_relecteur: v?.commentaire ?? null });
        });
      } catch (e) {
        out.verification = { statut: "non vérifié", raison: e.message };
      }
    }
    return { score_coherence: scoreCoherence(out.problemes), methode: "100 − 20 par problème grave, −10 moyen, −5 faible", ...out };
  },
  fallback: ({ text }) => {
    const problemes = [];
    // Deux phrases qui parlent du même sujet avec la même unité mais des valeurs différentes :
    // « Le budget est fixé à 1200 € » / « Le budget de 1500 € doit être validé »
    const mesures = [];
    for (const s of sentences(text)) {
      for (const m of s.matchAll(/(\d[\d\s.,]*?)\s?(€|%|euros?|personnes|jours|heures|places)/gi)) {
        mesures.push({ s, val: m[1].replace(/\s/g, ""), unit: m[2].toLowerCase().replace(/euros?/, "€"), tokens: tokenize(s).filter((t) => !/^\d/.test(t)) });
      }
    }
    const signales = new Set();
    mesures.forEach((a, i) =>
      mesures.slice(i + 1).forEach((b) => {
        if (a.unit !== b.unit || a.val === b.val) return;
        const key = a.tokens.find((t) => t.length > 3 && b.tokens.includes(t));
        if (!key || signales.has(key + a.unit)) return;
        signales.add(key + a.unit);
        problemes.push({
          type: "contradiction", gravite: "haute", extrait: `${a.s} / ${b.s}`,
          explication: `Deux valeurs différentes pour « ${key} » : ${a.val} ${a.unit} et ${b.val} ${b.unit}.`,
          suggestion: "Vérifier la bonne valeur.", source: null,
        });
      })
    );
    const dupes = new Set();
    for (const s of sentences(text)) {
      if (s.length > 25 && dupes.has(s)) problemes.push({ type: "incoherence", gravite: "faible", extrait: s, explication: "Phrase en double.", suggestion: "Supprimer le doublon.", source: null });
      dupes.add(s);
    }
    if (!text.match(DATE_RE)) problemes.push({ type: "information_manquante", gravite: "moyenne", extrait: "", explication: "Aucune date trouvée dans le document.", suggestion: "Ajouter une date.", source: null });
    const ps = mergeFindings(runChecks(text), problemes.map((p) => ({ ...p, confirme: null, commentaire_relecteur: null })));
    return {
      score_coherence: scoreCoherence(ps), methode: "100 − 20 par problème grave, −10 moyen, −5 faible",
      detecte_par: "heuristiques", verification: { statut: "non vérifié", raison: "analyse sans modèle" }, problemes: ps, ecartes: [],
    };
  },
};

// ───────────────────────── 4. Structureur ─────────────────────────
const StructureSchema = z.object({
  champs: z.array(z.object({ cle: z.string(), valeur: z.string(), categorie: z.string() })),
  dates: z.array(z.object({ date: z.string(), evenement: z.string() })),
  actions: z.array(z.object({ action: z.string(), responsable: z.string().nullable(), echeance: z.string().nullable() })),
});

export const structureur = {
  id: "structureur",
  label: "Structureur",
  description: "Transforme le texte libre en données exploitables",
  ai: ({ text, analysis }) =>
    askStructured({
      system:
        `${BASE} Ton rôle : extraire les informations du document sous forme de données. ` +
        `champs = paires clé/valeur importantes ; dates = chronologie ; actions = tâches à réaliser.`,
      prompt: `Type de document : ${analysis?.type_document ?? "inconnu"}.\n${doc(text)}`,
      schema: StructureSchema,
    }),
  fallback: ({ text }) => {
    const lines = text.split("\n").map((l) => l.trim());
    return {
      champs: lines
        .map((l) => l.match(/^[-*]?\s*([^:]{2,40}?)\s*:\s*(.+)$/))
        .filter(Boolean)
        .map((m) => ({ cle: m[1], valeur: m[2], categorie: "général" })),
      dates: lines.flatMap((l) => [...l.matchAll(DATE_RE)].map((m) => ({ date: m[0], evenement: l.slice(0, 120) }))),
      actions: lines
        .filter((l) => /(\[ \]|à faire|todo|action\s*:|doit|devra)/i.test(l))
        .map((l) => ({ action: l.replace(/^[-*]\s*(\[ \])?\s*/, ""), responsable: null, echeance: l.match(DATE_RE)?.[0] ?? null })),
    };
  },
};

// ───────────────────────── 5. Fiabilité (défi « Info ou intox ? ») ─────────────────────────
// Méthode explicable : le LLM note chaque critère, mais le score global est
// une moyenne pondérée calculée ici, de façon transparente.
// bas / haut : ce que vaut une note de 0 et de 10, donné aux modèles (sans ces repères, le petit modèle
// lisait « neutralité » à l'envers et mettait 10/10 à « partagez avant que ce soit censuré ! »).
export const CRITERES = [
  { id: "sources", nom: "Sources citées et vérifiables", poids: 3,
    bas: "aucune source, ou « un scientifique », « on dit », « des études » sans référence", haut: "organisme, étude ou document nommé, avec date ou lien" },
  { id: "precision", nom: "Chiffres précis et contextualisés", poids: 2,
    bas: "aucun chiffre, ou des chiffres sans unité, période ni lieu", haut: "chiffres précis avec unité, période, lieu et méthode" },
  { id: "neutralite", nom: "Ton neutre (peu d'émotion, pas de sensationnalisme)", poids: 2,
    bas: "appels à partager, urgence, peur, majuscules, points d'exclamation, complot (« censuré », « on vous cache »)", haut: "ton factuel et posé, aucun marqueur émotionnel" },
  { id: "nuance", nom: "Nuance (pas de généralisations absolues)", poids: 1,
    bas: "« tous », « toujours », « à coup sûr », « prouvé » sans réserve", haut: "réserves, conditions, limites de la conclusion" },
  { id: "coherence", nom: "Cohérence interne", poids: 2,
    bas: "affirmations qui se contredisent ou conclusion qui ne découle pas des faits", haut: "faits et conclusion cohérents entre eux" },
];

/**
 * Indices de surface relevés sans IA : marqueurs émotionnels, formulations absolues, mentions de source,
 * chiffres. Donnés aux modèles comme repères et utilisés seuls en mode sans modèle.
 */
const dedoublonner = (l) => l.filter((x, i) => x === "!" || l.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);

export function indicesSurface(text) {
  const trouver = (re) => [...text.matchAll(re)].map((m) => m[0].trim());
  // Un même mot peut être repéré deux fois (« URGENT » : majuscules et mot d'urgence) : compté une fois.
  const emotion = dedoublonner([
    ...trouver(/!+/g),
    ...trouver(/(?<![\p{L}])\p{Lu}{4,}(?![\p{L}])/gu),
    ...trouver(/(?<![\p{L}])(partagez|faites tourner|avant que (?:ce soit|ça soit) (?:censuré|supprimé)|censur\p{L}*|on (?:vous|nous) (?:le |la |les )?(?:cache|ment)|(?:vous |nous )?(?:le |la |les )?cachent|ils ne veulent pas que|réveillez-vous|choquant|incroyable|scandale|urgent|vérité cachée)(?![\p{L}])/giu),
  ]);
  const absolus = trouver(/(?<![\p{L}\d])(toujours|jamais|tous|toutes|personne|100 ?%|aucun doute|à coup sûr|prouv[eé](?:e?s?)?)(?![\p{L}\d])/giu);
  const sources = trouver(/https?:\/\/\S+|(?<![\p{L}])(selon|d'après|source\s*:|étude|rapport de)(?![\p{L}])/giu);
  const chiffres = trouver(/\d+([.,]\d+)?\s?%|\d{3,}/g);
  return { emotion, absolus, sources, chiffres };
}

const listeIndices = (l) => (l.length ? [...new Set(l.map((x) => x.toLowerCase()))].slice(0, 8).map((x) => `« ${x} »`).join(", ") : "aucun");

const FiabiliteSchema = z.object({
  criteres: z.array(
    z.object({
      id: z.enum(CRITERES.map((c) => c.id)),
      // Ordre voulu : citer et justifier AVANT de noter (le modèle écrit les champs dans cet ordre).
      extraits: z.array(z.string()).describe("citations exactes qui justifient la note"),
      justification: z.string(),
      score: z.number().describe("0 (très mauvais pour la fiabilité) à 10 (excellent pour la fiabilité)"),
    })
  ),
  incertitudes: z.array(z.string()).describe("ce qu'on ne peut pas vérifier depuis le texte seul"),
});

const clamp10 = (n) => Math.max(0, Math.min(10, n));
const defCritere = (id) => CRITERES.find((x) => x.id === id);

function verdict(criteres, incertitude = 0) {
  const poids = criteres.reduce((s, c) => s + c.poids, 0);
  const score = poids ? Math.round((criteres.reduce((s, c) => s + c.score * c.poids, 0) / poids) * 10) : 0;
  const v = (x) => (x >= 70 ? "plutôt fiable" : x >= 45 ? "à vérifier" : "douteux");
  // Si l'intervalle [score ± incertitude] chevauche un seuil, on ne tranche pas.
  const tranche = v(score - incertitude) === v(score + incertitude);
  return { score_global: score, verdict: tranche ? v(score) : "à vérifier (les modèles divergent)" };
}

export const fiabilite = {
  id: "fiabilite",
  label: "Fiabilité",
  description: "Estime la fiabilité (score multicritère explicable), notée indépendamment par 2 modèles",
  ai: async ({ text }) => {
    const ind = indicesSurface(text);
    const params = {
      system:
        `${BASE} Ton rôle : évaluer la fiabilité de l'information, critère par critère, avec des citations. ` +
        `Pour chaque critère, cite d'abord les extraits, justifie, puis note de 0 à 10. ` +
        `Une note HAUTE veut toujours dire « bon signe de fiabilité », une note BASSE « mauvais signe ». Repères :\n` +
        CRITERES.map((c) => `- ${c.id} (${c.nom}) : 0 = ${c.bas} ; 10 = ${c.haut}.`).join("\n") +
        `\nNote chaque critère une seule fois.`,
      prompt:
        `${doc(text)}\n<indices_automatiques>\n` +
        `Marqueurs émotionnels : ${listeIndices(ind.emotion)}\nFormulations absolues : ${listeIndices(ind.absolus)}\n` +
        `Mentions de source : ${listeIndices(ind.sources)}\nChiffres : ${listeIndices(ind.chiffres)}\n` +
        `</indices_automatiques>\nCes indices sont relevés automatiquement : vérifie-les dans le texte, ils peuvent être incomplets.`,
      schema: FiabiliteSchema,
    };
    // Deux avis indépendants, en parallèle, chacun sur sa machine.
    // (si un seul modèle est disponible, inutile de lui demander deux fois la même chose)
    const [ra, rb] = await Promise.allSettled([ask(params), aiStatus().crossCheck ? ask({ ...params, route: "verification" }) : Promise.reject(new Error("pas de second modèle"))]);
    const avis = [ra, rb].filter((r) => r.status === "fulfilled").map((r) => r.value);
    if (!avis.length) throw ra.reason;
    // Même modèle deux fois (une machine en panne) : ce n'est pas un second avis indépendant.
    if (avis.length === 2 && avis[0].by.split(" · ")[1] === avis[1].by.split(" · ")[1]) avis.pop();

    const parId = avis.map((a) => Object.fromEntries(a.data.criteres.map((c) => [c.id, c])));
    const criteres = CRITERES.map((def) => {
      const notes = parId.map((m, i) => m[def.id] && { par: avis[i].by, score: clamp10(m[def.id].score), justification: m[def.id].justification, extraits: m[def.id].extraits }).filter(Boolean);
      if (!notes.length) return null;
      const score = Math.round((notes.reduce((s, n) => s + n.score, 0) / notes.length) * 10) / 10;
      return {
        id: def.id, nom: def.nom, poids: def.poids, score,
        ecart: notes.length === 2 ? Math.abs(notes[0].score - notes[1].score) : null,
        avis: notes.map(({ par, score, justification }) => ({ par, score, justification })),
        justification: notes[0].justification,
        extraits: [...new Set(notes.flatMap((n) => n.extraits))].slice(0, 4),
      };
    }).filter(Boolean);

    // Incertitude (en points sur 100) = moyenne pondérée des demi-écarts entre les deux modèles.
    const doubles = criteres.filter((c) => c.ecart !== null);
    const poidsD = doubles.reduce((s, c) => s + c.poids, 0);
    const incertitude = poidsD ? Math.round(doubles.reduce((s, c) => s + (c.ecart / 2) * 10 * c.poids, 0) / poidsD) : null;

    const incertitudes = [...new Set(avis.flatMap((a) => a.data.incertitudes))];
    for (const c of doubles.filter((c) => c.ecart >= 3)) {
      incertitudes.unshift(`Les deux modèles divergent sur « ${c.nom} » (${c.avis.map((a) => `${a.score}/10 pour ${a.par}`).join(", ")}).`);
    }
    if (avis.length === 1) incertitudes.push(`Un seul modèle disponible (${avis[0].by}) : pas de second avis pour mesurer l'incertitude.`);

    return {
      ...verdict(criteres, incertitude ?? 0),
      incertitude_points: incertitude,
      avis_independants: avis.length,
      modeles: avis.map((a) => a.by),
      criteres,
      incertitudes,
      methode:
        avis.length === 2
          ? "chaque critère est noté indépendamment par 2 modèles ; note = moyenne des deux ; score = moyenne pondérée par le poids des critères ; incertitude = moyenne pondérée des demi-écarts"
          : "moyenne pondérée des critères notés par le modèle",
    };
  },
  fallback: ({ text }) => {
    const words = Math.max(1, text.split(/\s+/).length);
    const ind = indicesSurface(text);
    const [sources, chiffres, emotion, absolus] = [ind.sources.length, ind.chiffres.length, ind.emotion.length, ind.absolus.length];
    const c = (id, score, justification) => ({ id, nom: defCritere(id).nom, poids: defCritere(id).poids, score: clamp10(score), ecart: null, avis: [], justification, extraits: [] });
    const criteres = [
      c("sources", sources ? 4 + sources * 2 : 2, `${sources} indice(s) de source trouvés`),
      c("precision", chiffres && sources ? 7 : chiffres ? 4 : 5, `${chiffres} chiffre(s), ${sources ? "avec" : "sans"} source`),
      c("neutralite", 10 - Math.round((emotion / words) * 400), `${emotion} marqueur(s) émotionnel(s)`),
      c("nuance", 10 - absolus * 2, `${absolus} formulation(s) absolue(s)`),
      c("coherence", 6, "non évaluable sans IA"),
    ];
    return {
      ...verdict(criteres), incertitude_points: null, avis_independants: 0, modeles: [], criteres,
      incertitudes: ["Analyse heuristique sans modèle : seuls des indices de surface sont mesurés."], methode: "heuristiques (comptage d'indices)",
    };
  },
};

// ───────────────────────── 6. Synthèse ─────────────────────────
const SyntheseSchema = z.object({
  tldr: z.string().describe("une phrase"),
  resume: z.string().describe("5 lignes maximum"),
  points_cles: z.array(z.string()),
});

export const synthese = {
  id: "synthese",
  label: "Synthèse",
  description: "Résume le document",
  ai: ({ text, corrected }) =>
    askStructured({
      system: `${BASE} Ton rôle : produire une synthèse fidèle et courte.`,
      prompt: doc(corrected || text),
      schema: SyntheseSchema,
    }),
  fallback: ({ text, corrected }) => {
    const src = corrected || text;
    const freq = {};
    for (const w of tokenize(src)) freq[w] = (freq[w] || 0) + 1;
    const ranked = sentences(src)
      .map((s, i) => ({ s, i, score: tokenize(s).reduce((a, w) => a + freq[w], 0) / Math.sqrt(tokenize(s).length || 1) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .sort((a, b) => a.i - b.i);
    return {
      tldr: ranked[0]?.s ?? "",
      resume: ranked.map((r) => r.s).join(" "),
      points_cles: paragraphs(src).map((p) => sentences(p)[0]).filter(Boolean).slice(0, 5),
    };
  },
};

export const AGENTS = { analyste, correcteur, coherence, structureur, fiabilite, synthese };
export { readability };
