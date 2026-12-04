// Heuristiques de la fiche de session Surfrider : dates, heures, lieux, fréquentation, pollution,
// produits, symptômes, vérifications et relances. Module PUR : aucun import, ni node:*, ni process,
// ni appel à un modèle. Il tourne à l'identique sur le serveur (surf.js) et dans le navigateur
// (PWA hors ligne, défi Frugal AI) : sans réseau, le récit devient une fiche dans le téléphone.
// Seul import : surf-commun.js, module pur lui aussi (clés et libellés communs à toutes les faces).
import { DISCIPLINES, SYMPTOMES as LISTE_SYMPTOMES } from "./surf-commun.js";

/** Clés des disciplines (libellés : DISCIPLINES de surf-commun.js). */
export const ACTIVITES = DISCIPLINES.map((d) => d.cle);
export const PRODUITS = ["aucun", "creme_solaire", "parfum_deodorant", "creme_hydratante", "maquillage", "essence", "cigarette", "engrais_pesticides", "peintures", "autre"];
/** Clés des symptômes (gastro, irritation, conjonctivite, orl, autre) : libellés dans surf-commun.js. */
export const SYMPTOMES = LISTE_SYMPTOMES.map((s) => s.cle);


// ───────────────────────── Dates et heures ─────────────────────────
export const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS = { janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12 };
const strip = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const iso = (d) => (Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10));
/** Vraie date AAAA-MM-JJ (2026-02-31 et 2026-13-01 refusées). */
export const dateValide = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof s === "string" ? s : "");
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
};
/** Date de référence sûre : celle donnée si elle est valide, sinon aujourd'hui. */
export const dateReference = (s) => (dateValide(s) ? s : new Date().toISOString().slice(0, 10));
const addDays = (d, k) => new Date(d.getTime() + k * 86_400_000);
export const toMin = (hhmm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm ?? ""); return m ? +m[1] * 60 + +m[2] : null; };
const toHHMM = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Date de la session déduite du texte (explicite ou relative), ou null. */
export function resolveDate(text, ref) {
  const t = strip(text);
  const today = new Date(`${ref}T12:00:00Z`);
  let m = t.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/);
  if (m) return iso(new Date(Date.UTC(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2] - 1, +m[1])));
  m = t.match(/\b(\d{1,2})(?:er)? (janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)(?: (\d{4}))?\b/);
  if (m) return iso(new Date(Date.UTC(m[3] ? +m[3] : today.getUTCFullYear(), MOIS[m[2]] - 1, +m[1])));
  if (/\bavant[- ]hier\b/.test(t)) return iso(addDays(today, -2));
  if (/\bhier\b/.test(t)) return iso(addDays(today, -1));
  if (/\b(aujourd'?hui|ce matin|cet apres[- ]?midi|cet aprem|ce midi|ce soir|tout a l'heure)\b/.test(t)) return iso(today);
  m = t.match(/\b(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)( dernier)?\b/);
  if (m) {
    const back = (today.getUTCDay() - JOURS.indexOf(m[1]) + 7) % 7 || 7; // le dernier jour de ce nom, avant aujourd'hui
    return iso(addDays(today, -back));
  }
  return null;
}

/** Heures et durée trouvées dans le texte : « de 9h à 11h30 », « 9h-11h », « 2h », « 1h30 », « 90 min ». */
export function parseTimes(text) {
  const t = strip(text);
  const h = (H, M) => `${String(+H).padStart(2, "0")}:${String(+(M || 0)).padStart(2, "0")}`;
  const out = { heure_debut: null, heure_fin: null, duree_minutes: null };
  const range = t.match(/\b(?:de |entre )?(\d{1,2})\s*h\s*(\d{2})?\s*(?:a|-|et|jusqu'a)\s*(\d{1,2})\s*h\s*(\d{2})?/);
  if (range) { out.heure_debut = h(range[1], range[2]); out.heure_fin = h(range[3], range[4]); }
  else {
    const start = t.match(/\b(?:a partir de|des|depuis|a|vers)\s+(\d{1,2})\s*h\s*(\d{2})?/);
    if (start) out.heure_debut = h(start[1], start[2]);
  }
  // Durée annoncée, cherchée hors de la plage horaire déjà lue (« 3h de surf, de 9h à 10h »).
  const rest = range ? t.replace(range[0], " ") : t;
  const dur = rest.match(/\b(\d{1,2})\s*h\s*(\d{2})?\b(?!\s*(?:a|-|et)\s*\d)(?=[^\d]*(?:de surf|de session|dans l'eau|a l'eau|de bodyboard|de kite|$|[,. ]))/);
  const min = rest.match(/\b(\d{2,3})\s*(?:min|minutes)\b/);
  const demi = /\b(une )?demi[- ]heure\b/.test(rest);
  const isStartTime = dur && /\b(?:a|vers|des|depuis|a partir de)\s*$/.test(rest.slice(0, dur.index));
  if (min) out.duree_minutes = +min[1];
  else if (dur && !isStartTime) out.duree_minutes = +dur[1] * 60 + +(dur[2] || 0);
  else if (demi) out.duree_minutes = 30;
  return out;
}

// ───────────────────────── Extraction sans modèle ─────────────────────────
const WORDS_NUM = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, quinzaine: 15, vingtaine: 20, trentaine: 30, dizaine: 10, cinquantaine: 50, centaine: 100 };
function count(t, re) {
  const m = t.match(re);
  if (!m) return null;
  const v = m[1];
  return /^\d+$/.test(v) ? +v : WORDS_NUM[v] ?? null;
}

export function heuristicFiche(text, ref) {
  const t = strip(text);
  const has = (re) => re.test(t);
  const NUM = "(\\d+|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|une dizaine|dizaine|quinzaine|vingtaine|trentaine|cinquantaine|centaine)";
  const num = (what) => count(t.replace(/une (dizaine|quinzaine|vingtaine|trentaine|cinquantaine|centaine)/g, "$1"), new RegExp(`${NUM}\\s+(?:de\\s+)?${what}`));
  // Lieux : « aux Cavaliers à Anglet » → spot = Cavaliers, ville = Anglet.
  const lieux = [...text.matchAll(/(?:^|[\s,(])(?:à|a|aux|au|sur|spot\s*:?)\s+(?:la plage (?:de |du |des )?|l'|la |les |le )?([A-ZÉÈÀ][\wéèêàâîôûç'-]+(?:\s+(?:de |du |des |d'|la |le )?[A-ZÉÈÀ][\wéèêàâîôûç'-]+)*)/g)].map((m) => m[1].trim());
  const produits = [];
  if (has(/creme solaire|ecran (?:total|solaire)|spf/)) produits.push("creme_solaire");
  if (has(/parfum|deo(?:dorant)?\b/)) produits.push("parfum_deodorant");
  if (has(/creme hydratante|hydratant/)) produits.push("creme_hydratante");
  if (has(/maquillage|mascara|fond de teint/)) produits.push("maquillage");
  if (has(/essence|carburant|\bfait le plein\b/)) produits.push("essence");
  if (has(/cigarette|clope|fume/)) produits.push("cigarette");
  if (has(/engrais|pesticide/)) produits.push("engrais_pesticides");
  if (has(/peinture/)) produits.push("peintures");
  const negatedProducts = has(/\b(pas|aucun|sans) (de )?(creme|produit)/);
  const symptomes = [];
  if (has(/otite|mal (?:a|aux) l'?oreille|oreille|sinus|mal a la gorge/)) symptomes.push("orl");
  if (has(/gastro|diarrh|vomi|mal au ventre/)) symptomes.push("gastro");
  if (has(/irritation|boutons|demangeaison|rougeur|gratte/)) symptomes.push("irritation");
  if (has(/conjonctivite|yeux qui piquent|yeux rouges/)) symptomes.push("conjonctivite");
  const noDechets = has(/\b(pas|aucun|sans) (de )?dechets?\b|\beau (tres )?propre\b|rien vu/);
  const dechets = has(/dechet|plastique|sac|bouteille|canette|megot|filet|polystyrene|ordure/) && !noDechets;
  const dechetsDesc = text.match(/(?:des?|plein de|quelques)\s+((?:sacs?|bouteilles?|canettes?|mégots?|filets?|morceaux?|déchets?)[^,.;]*)/i);
  const activite = ["bodyboard", "longboard", "kitesurf", "windsurf", "wingfoil", "paddle", "plongee", "natation"].find((a) => t.includes(a.replace("plongee", "plong")) || (a === "kitesurf" && /\bkite\b/.test(t))) ?? (has(/\bsurf/) ? "surf" : null);
  return {
    ville: lieux[1] ?? null,
    spot: lieux[0] ?? null,
    waterman: null,
    activite,
    date: resolveDate(text, ref),
    ...parseTimes(text),
    frequentation: {
      baigneurs: num("baigneurs?"),
      pratiquants: num("(?:surfeurs?|pratiquants?|riders?|kiteurs?|bodyboardeurs?)"),
      bateaux_peche: num("bateaux? de peche"),
      bateaux_loisir: num("bateaux? de (?:loisir|plaisance)|jet[- ]?skis?"),
      bateaux_voile: num("(?:bateaux? a voiles?|voiliers?)"),
    },
    produits: negatedProducts && !produits.length ? ["aucun"] : produits.length ? produits : negatedProducts ? ["aucun"] : [],
    pollution: {
      dechets: dechets ? true : noDechets ? false : null,
      dechets_description: dechets && dechetsDesc ? dechetsDesc[1].trim() : null,
      eau_trouble: has(/eau (?:tres |un peu )?(?:trouble|marron|sale|brune|verdatre)|trouble/) ? true : has(/eau (?:tres )?(?:claire|propre|limpide)/) ? false : null,
      odeur: has(/odeur|ca sentait|puait|egout/) ? true : null,
      mousse_ou_irisation: has(/mousse|irise|film gras|hydrocarbure|nappe/) ? true : null,
      autre: null,
    },
    symptomes,
    conditions: {
      houle: (t.match(/\b(\d(?:[.,]\d)?)\s*(?:m|metres?)\b/) || [])[0] ?? null,
      vent: (t.match(/\bvent (?:de )?(?:\w+ )?(?:on|off|cross)?[- ]?shore\b|\b(?:offshore|onshore)\b/) || [])[0] ?? null,
      maree: (t.match(/\b(?:maree )?(?:montante|descendante|basse|haute|etale)\b/) || [])[0] ?? null,
      meteo: null,
    },
    remarques: null,
  };
}

// ───────────────────────── Vérifications et relances ─────────────────────────

/** Complète par calcul (durée ↔ heures) et relève les anomalies. Modifie la fiche. */
export function checkFiche(f, ref) {
  const anomalies = [];
  const d = toMin(f.heure_debut);
  const e = toMin(f.heure_fin);
  if (d !== null && e !== null) {
    if (e <= d) anomalies.push({ champ: "heure_fin", message: `L'heure de fin (${f.heure_fin}) n'est pas après l'heure de début (${f.heure_debut}).` });
    else {
      const calc = e - d;
      if (f.duree_minutes !== null && Math.abs(f.duree_minutes - calc) > 15)
        anomalies.push({ champ: "duree_minutes", message: `La durée annoncée (${f.duree_minutes} min) ne correspond pas aux heures (${calc} min) : les heures font foi.` });
      f.duree_minutes = calc;
    }
  } else if (d !== null && f.duree_minutes) f.heure_fin = toHHMM(d + f.duree_minutes);
  else if (e !== null && f.duree_minutes && e - f.duree_minutes >= 0) f.heure_debut = toHHMM(e - f.duree_minutes);
  if (f.duree_minutes !== null && f.duree_minutes > 8 * 60) anomalies.push({ champ: "duree_minutes", message: `Durée de ${Math.round(f.duree_minutes / 60)} h : inhabituelle pour une session, à confirmer.` });
  if (f.date && ref && f.date > ref) anomalies.push({ champ: "date", message: `La date (${f.date}) est dans le futur.` });
  for (const [k, v] of Object.entries(f.frequentation)) if (v !== null && (v < 0 || v > 5000)) { anomalies.push({ champ: `frequentation.${k}`, message: `Valeur impossible (${v}).` }); f.frequentation[k] = null; }
  f.produits = [...new Set(f.produits)];
  if (f.produits.length > 1) f.produits = f.produits.filter((p) => p !== "aucun");
  f.symptomes = [...new Set(f.symptomes)];
  return anomalies;
}

const RELANCES = [
  ["spot", (f) => !f.spot, "Sur quel spot (quelle plage) avez-vous pratiqué ?"],
  ["ville", (f) => !f.ville, "Dans quelle ville ou commune ?"],
  ["date", (f) => !f.date, "Quel jour était-ce ?"],
  ["heure_debut", (f) => !f.heure_debut, "À quelle heure êtes-vous entré·e dans l'eau ?"],
  ["duree_minutes", (f) => !f.duree_minutes, "Combien de temps êtes-vous resté·e dans l'eau ?"],
  ["produits", (f) => !f.produits.length, "Avez-vous utilisé des produits aujourd'hui (crème solaire, déodorant, parfum, maquillage…) ? Répondez « aucun » sinon."],
  ["pollution", (f) => Object.values(f.pollution).every((v) => v === null), "Avez-vous remarqué une pollution (déchets, eau trouble, odeur, mousse) ?"],
  ["frequentation", (f) => Object.values(f.frequentation).every((v) => v === null), "Combien de personnes environ dans l'eau (surfeurs, baigneurs) ? Des bateaux ?"],
];

/** Champs utiles à Surfrider encore vides, avec la question à poser au surfeur. */
export function missingFields(f) {
  return RELANCES.filter(([, empty]) => empty(f)).map(([champ, , question]) => ({ champ, question }));
}

/** Fusionne une fiche précédente et de nouvelles informations (réponse à une relance). */
export function mergeFiche(prev, next) {
  if (!prev || typeof prev !== "object") return next;
  const pick = (a, b2) => (b2 !== null && b2 !== undefined ? b2 : a);
  const out = { ...prev };
  for (const [k, v] of Object.entries(next)) {
    // Fiche précédente venue du client : une liste ou un objet attendu peut être d'un autre type.
    if (Array.isArray(v)) out[k] = [...new Set([...(Array.isArray(prev[k]) ? prev[k] : []), ...v])];
    else if (v && typeof v === "object") {
      const p = prev[k] && typeof prev[k] === "object" && !Array.isArray(prev[k]) ? prev[k] : {};
      out[k] = Object.fromEntries(Object.keys({ ...p, ...v }).map((kk) => [kk, pick(p[kk], v[kk])]));
    }
    else out[k] = pick(prev[k], v);
  }
  return out;
}

/**
 * Complète la fiche du modèle avec les valeurs trouvées par les heuristiques, sans jamais écraser le modèle.
 * Les listes ne sont pas fusionnées (« aucun » + « creme_solaire » serait contradictoire) : on prend celle
 * des heuristiques seulement si le modèle a rendu une liste vide.
 */
export function completerVides(modele, heur) {
  const vide = (v) => v === null || v === undefined || v === "";
  const out = { ...modele };
  for (const [k, hv] of Object.entries(heur)) {
    const mv = modele[k];
    if (Array.isArray(hv)) out[k] = Array.isArray(mv) && mv.length ? mv : hv;
    else if (hv && typeof hv === "object") out[k] = Object.fromEntries(Object.keys({ ...hv, ...mv }).map((kk) => [kk, vide(mv?.[kk]) ? hv[kk] ?? null : mv[kk]]));
    else out[k] = vide(mv) ? hv ?? null : mv;
  }
  return out;
}

export const DONNEES_SENSIBLES =
  "La fiche contient des données de santé (symptômes) : données sensibles (RGPD, art. 9), à ne collecter qu'avec un consentement explicite.";

/**
 * Fiche complète sans modèle ni réseau : ce que fait le téléphone hors ligne.
 * Même résultat que remplirFiche() en mode dégradé (heuristiques + calculs + relances).
 */
export function ficheHorsLigne({ text, aujourdhui, fichePrecedente } = {}) {
  const ref = dateReference(aujourdhui);
  const fiche = mergeFiche(fichePrecedente, heuristicFiche(text, ref));
  const anomalies = checkFiche(fiche, ref);
  return {
    fiche,
    manquants: missingFields(fiche),
    anomalies,
    donnees_sensibles: fiche.symptomes.length ? DONNEES_SENSIBLES : null,
  };
}
