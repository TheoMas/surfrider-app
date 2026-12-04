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
// ───────────────────────── Langue du récit ─────────────────────────
/** Langues dont l'appli connaît les mots-clés et sait poser les relances. Les autres passent par le modèle. */
export const LANGUES = ["fr", "en", "es", "pt", "ar"];
const MOTS = {
  fr: /\b(le|la|les|de|des|et|ce|matin|hier|eau|avec|surfeurs?|heures?|aujourd'?hui|une?|je|j'ai|il y avait|plage)\b/g,
  en: /\b(the|and|this|morning|yesterday|water|with|surfers?|hours?|today|i|was|were|there|beach|lots|about|some|is|it|that|you|your|my|what|where|how|can|near|does)\b/g,
  es: /\b(el|los|las|y|esta|manana|ayer|agua|con|hoy|yo|habia|playa|unos?|muchas?|surfee|llevaba)\b/g,
  pt: /\b(o|os|as|e|hoje|ontem|agua|com|eu|havia|praia|uns|umas?|muito|muita|surfei|na|no|em|de manha)\b/g,
};
/**
 * Langue probable d'un récit : arabe dès qu'il est écrit en alphabet arabe (arabe standard, hassaniya,
 * darija…), sinon celle dont on reconnaît le plus de petits mots. Français par défaut.
 */
export function detecterLangue(text) {
  const brut = String(text ?? "");
  if ((brut.match(/[\u0600-\u06FF]/g) || []).length >= 3) return "ar";
  const t = strip(brut);
  let meilleure = "fr", max = 0;
  for (const [l, re] of Object.entries(MOTS)) {
    const n = (t.match(re) || []).length;
    if (n > max) { max = n; meilleure = l; }
  }
  return meilleure;
}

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
  if (/\bavant[- ]hier\b|\bday before yesterday\b|\banteayer\b|\banteontem\b|اول امس|أول أمس/.test(t)) return iso(addDays(today, -2));
  if (/\bhier\b|\byesterday\b|\bayer\b|\bontem\b|امس|أمس|البارح/.test(t)) return iso(addDays(today, -1));
  if (/\b(aujourd'?hui|ce matin|cet apres[- ]?midi|cet aprem|ce midi|ce soir|tout a l'heure)\b/.test(t)) return iso(today);
  if (/\b(today|this (?:morning|afternoon|evening)|tonight|hoy|esta (?:manana|tarde|noche)|hoje|esta (?:manha|tarde|noite))\b|اليوم|هذا الصباح|الصباح/.test(t)) return iso(today);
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
  const min = rest.match(/\b(\d{2,3})\s*(?:min|minutes|minutos|mins)\b/);
  const heuresEtr = rest.match(/\b(\d{1,2}(?:[.,]5)?)\s*(?:hours?|hrs?|horas?)\b/);
  const heuresMots = rest.match(new RegExp(`\\b(${Object.keys(HEURES_MOTS).join("|")})\\s+(?:hours?|horas?|heures?)\\b`));
  const demi = /\b(une )?demi[- ]heure\b/.test(rest);
  const isStartTime = dur && /\b(?:a|vers|des|depuis|a partir de)\s*$/.test(rest.slice(0, dur.index));
  if (min) out.duree_minutes = +min[1];
  else if (heuresEtr) out.duree_minutes = Math.round(Number(heuresEtr[1].replace(",", ".")) * 60);
  else if (heuresMots) out.duree_minutes = HEURES_MOTS[heuresMots[1]] * 60;
  // Arabe : « ساعتين » (deux heures, duel), « ساعة » (une heure), « نصف ساعة » (une demi-heure).
  else if (/نصف ساعة/.test(t)) out.duree_minutes = 30;
  else if (/ساعتين|ساعتان/.test(t)) out.duree_minutes = 120;
  else if (/ثلاث ساعات/.test(t)) out.duree_minutes = 180;
  else if (/ساعة ونصف/.test(t)) out.duree_minutes = 90;
  else if (/\bساعة\b|^ساعة|\sساعة/.test(t)) out.duree_minutes = 60;
  else if (dur && !isStartTime) out.duree_minutes = +dur[1] * 60 + +(dur[2] || 0);
  else if (demi) out.duree_minutes = 30;
  return out;
}

// Durées en toutes lettres : « two hours », « dos horas », « duas horas », « deux heures ».
const HEURES_MOTS = { one: 1, an: 1, two: 2, three: 3, une: 1, deux: 2, trois: 3, una: 1, dos: 2, tres: 3, uma: 1, duas: 2, dois: 2 };

// ───────────────────────── Extraction sans modèle ─────────────────────────
const WORDS_NUM = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, quinzaine: 15, vingtaine: 20, trentaine: 30, dizaine: 10, cinquantaine: 50, centaine: 100 };
// Anglais et espagnol : « about twenty surfers », « unos veinte surfistas », « a dozen ».
const WORDS_NUM_ETR = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, dozen: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100,
  uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, docena: 12, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, cien: 100,
  dez: 10, quinze: 15, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, cem: 100,
};
function count(t, re) {
  const m = t.match(re);
  if (!m) return null;
  const v = m[1];
  return /^\d+$/.test(v) ? +v : WORDS_NUM[v] ?? null;
}

// Arabe : « عشرين راكب أمواج » (vingt surfeurs), chiffres arabes ou occidentaux devant le mot.
const NOMBRES_AR = { "عشرة": 10, "عشر": 10, "خمسة عشر": 15, "عشرين": 20, "عشرون": 20, "ثلاثين": 30, "ثلاثون": 30, "أربعين": 40, "خمسين": 50, "مئة": 100, "مائة": 100 };
function nombreArabe(t, quoi) {
  const chiffres = t.replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c)));
  const m = chiffres.match(new RegExp(`(\\d+|${Object.keys(NOMBRES_AR).sort((a, b) => b.length - a.length).join("|")})\\s+(?:${quoi.source})`));
  return m ? (/^\\d+$/.test(m[1]) ? +m[1] : NOMBRES_AR[m[1]]) : null;
}

export function heuristicFiche(text, ref) {
  const t = strip(text);
  const has = (re) => re.test(t);
  const NUM = "(\\d+|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|une dizaine|dizaine|quinzaine|vingtaine|trentaine|cinquantaine|centaine)";
  const num = (what) => count(t.replace(/une (dizaine|quinzaine|vingtaine|trentaine|cinquantaine|centaine)/g, "$1"), new RegExp(`${NUM}\\s+(?:de\\s+)?${what}`));
  const NUM_ETR = `(\\d+|${Object.keys(WORDS_NUM_ETR).join("|")})`;
  const numEtr = (what) => {
    const m = t.match(new RegExp(`\\b${NUM_ETR}\\s+(?:${what})`));
    return m ? (/^\\d+$/.test(m[1]) ? +m[1] : WORDS_NUM_ETR[m[1]]) : null;
  };
  // Lieux : « aux Cavaliers à Anglet » → spot = Cavaliers, ville = Anglet.
  const lieux = [...text.matchAll(/(?:^|[\s,(])(?:à|a|aux|au|sur|at|in|en|em|na|no|spot\s*:?)\s+(?:la plage (?:de |du |des )?|l'|la |les |le )?([A-ZÉÈÀ][\wéèêàâîôûç'-]+(?:\s+(?:de |du |des |d'|la |le )?[A-ZÉÈÀ][\wéèêàâîôûç'-]+)*)/g)].map((m) => m[1].trim());
  const produits = [];
  if (has(/creme solaire|ecran (?:total|solaire)|spf|sunscreen|sun ?cream|sunblock|protector solar|crema solar|bloqueador|protetor solar|واقي الشمس|كريم الشمس/)) produits.push("creme_solaire");
  if (has(/parfum|deo(?:dorant)?\b/)) produits.push("parfum_deodorant");
  if (has(/creme hydratante|hydratant/)) produits.push("creme_hydratante");
  if (has(/maquillage|mascara|fond de teint/)) produits.push("maquillage");
  if (has(/essence|carburant|\bfait le plein\b/)) produits.push("essence");
  if (has(/cigarette|clope|fume/)) produits.push("cigarette");
  if (has(/engrais|pesticide/)) produits.push("engrais_pesticides");
  if (has(/peinture/)) produits.push("peintures");
  const negatedProducts = has(/\b(pas|aucun|sans) (de )?(creme|produit)|\bno (?:sunscreen|products?|cream)\b|\bsin (?:crema|productos?|protector)\b/);
  const symptomes = [];
  if (has(/otite|mal (?:a|aux) l'?oreille|oreille|sinus|mal a la gorge/)) symptomes.push("orl");
  if (has(/gastro|diarrh|vomi|mal au ventre/)) symptomes.push("gastro");
  if (has(/irritation|boutons|demangeaison|rougeur|gratte/)) symptomes.push("irritation");
  if (has(/conjonctivite|yeux qui piquent|yeux rouges/)) symptomes.push("conjonctivite");
  const noDechets = has(/\b(pas|aucun|sans) (de )?dechets?\b|\beau (tres )?propre\b|rien vu|\bno (?:trash|litter|rubbish)\b|\bclean water\b|\bsin basura\b|\bagua limpia\b/);
  const dechets = has(/dechet|plastique|sac|bouteille|canette|megot|filet|polystyrene|ordure|trash|litter|rubbish|plastic|bags?\b|bottles?|cans\b|basura|plastico|bolsas?|botellas?|latas|lixo|sacos? de plastico|garrafas?|بلاستيك|أكياس|اكياس|قمامة|نفايات|زجاجات/) && !noDechets;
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
      baigneurs: num("baigneurs?") ?? numEtr("(?:swimmers|bathers|banistas|nadadores|banhistas)"),
      pratiquants: num("(?:surfeurs?|pratiquants?|riders?|kiteurs?|bodyboardeurs?)") ?? numEtr("(?:surfers|riders|kiters|bodyboarders|people in the water|surfistas|personas)") ?? nombreArabe(t, /راكب|راكبي|متزلج|شخص/),
      bateaux_peche: num("bateaux? de peche") ?? numEtr("(?:fishing boats?|barcos? de pesca)"),
      bateaux_loisir: num("bateaux? de (?:loisir|plaisance)|jet[- ]?skis?"),
      bateaux_voile: num("(?:bateaux? a voiles?|voiliers?)"),
    },
    produits: negatedProducts && !produits.length ? ["aucun"] : produits.length ? produits : negatedProducts ? ["aucun"] : [],
    pollution: {
      dechets: dechets ? true : noDechets ? false : null,
      dechets_description: dechets && dechetsDesc ? dechetsDesc[1].trim() : null,
      eau_trouble: has(/eau (?:tres |un peu )?(?:trouble|marron|sale|brune|verdatre)|trouble|murky|cloudy|muddy|dirty water|brown water|turbia|agua sucia|turva|agua suja|عكر|عكرة|ماء وسخ/) ? true : has(/eau (?:tres )?(?:claire|propre|limpide)|clear water|clean water|agua (?:clara|limpia|limpa)|ماء صافي/) ? false : null,
      odeur: has(/odeur|ca sentait|puait|egout|smell|stink|sewage|olor|peste|alcantarilla|cheiro|esgoto|رائحة/) ? true : null,
      mousse_ou_irisation: has(/mousse|irise|film gras|hydrocarbure|nappe|foam|oil|sheen|slick|espuma|aceite|mancha de|رغوة|زيت|بقعة/) ? true : null,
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

// Questions de relance, dans la langue du récit (français par défaut ; anglais pour une langue sans traduction).
const QUESTIONS = {
  fr: {
    spot: "Sur quel spot (quelle plage) avez-vous pratiqué ?",
    ville: "Dans quelle ville ou commune ?",
    date: "Quel jour était-ce ?",
    heure_debut: "À quelle heure êtes-vous entré·e dans l'eau ?",
    duree_minutes: "Combien de temps êtes-vous resté·e dans l'eau ?",
    produits: "Avez-vous utilisé des produits aujourd'hui (crème solaire, déodorant, parfum, maquillage…) ? Répondez « aucun » sinon.",
    pollution: "Avez-vous remarqué une pollution (déchets, eau trouble, odeur, mousse) ?",
    frequentation: "Combien de personnes environ dans l'eau (surfeurs, baigneurs) ? Des bateaux ?",
  },
  en: {
    spot: "Which spot (which beach) did you surf at?",
    ville: "In which town?",
    date: "Which day was it?",
    heure_debut: "What time did you get in the water?",
    duree_minutes: "How long were you in the water?",
    produits: "Did you use any products today (sunscreen, deodorant, perfume, make-up…)? Answer “none” otherwise.",
    pollution: "Did you notice any pollution (litter, murky water, smell, foam)?",
    frequentation: "Roughly how many people were in the water (surfers, swimmers)? Any boats?",
  },
  es: {
    spot: "¿En qué spot (qué playa) estuvo?",
    ville: "¿En qué ciudad o municipio?",
    date: "¿Qué día fue?",
    heure_debut: "¿A qué hora entró en el agua?",
    duree_minutes: "¿Cuánto tiempo estuvo en el agua?",
    produits: "¿Usó algún producto hoy (protector solar, desodorante, perfume, maquillaje…)? Responda «ninguno» si no.",
    pollution: "¿Notó alguna contaminación (basura, agua turbia, olor, espuma)?",
    frequentation: "¿Cuántas personas había más o menos en el agua (surfistas, bañistas)? ¿Barcos?",
  },
  pt: {
    spot: "Em que spot (que praia) esteve?",
    ville: "Em que cidade ou município?",
    date: "Que dia foi?",
    heure_debut: "A que horas entrou na água?",
    duree_minutes: "Quanto tempo ficou na água?",
    produits: "Usou algum produto hoje (protetor solar, desodorizante, perfume, maquilhagem…)? Responda «nenhum» se não.",
    pollution: "Reparou em alguma poluição (lixo, água turva, cheiro, espuma)?",
    frequentation: "Quantas pessoas havia mais ou menos na água (surfistas, banhistas)? Barcos?",
  },
  ar: {
    spot: "في أي شاطئ مارست الرياضة؟",
    ville: "في أي مدينة؟",
    date: "في أي يوم كان ذلك؟",
    heure_debut: "في أي ساعة دخلت الماء؟",
    duree_minutes: "كم من الوقت بقيت في الماء؟",
    produits: "هل استعملت اليوم منتجات (واقي الشمس، مزيل العرق، عطر، مكياج…)؟ أجب «لا شيء» إن لم تستعمل.",
    pollution: "هل لاحظت تلوثاً (نفايات، ماء عكر، رائحة، رغوة)؟",
    frequentation: "كم شخصاً تقريباً كان في الماء (راكبو الأمواج، سباحون)؟ هل كانت هناك قوارب؟",
  },
};

const RELANCES = [
  ["spot", (f) => !f.spot],
  ["ville", (f) => !f.ville],
  ["date", (f) => !f.date],
  ["heure_debut", (f) => !f.heure_debut],
  ["duree_minutes", (f) => !f.duree_minutes],
  ["produits", (f) => !f.produits.length],
  ["pollution", (f) => Object.values(f.pollution).every((v) => v === null)],
  ["frequentation", (f) => Object.values(f.frequentation).every((v) => v === null)],
];

/** Champs utiles à Surfrider encore vides, avec la question à poser au surfeur, dans sa langue. */
export function missingFields(f, langue = "fr") {
  const q = QUESTIONS[langue] ?? (langue && langue !== "fr" ? QUESTIONS.en : QUESTIONS.fr);
  return RELANCES.filter(([, empty]) => empty(f)).map(([champ]) => ({ champ, question: q[champ] }));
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

/** Message « vérifiez le spot », dans la langue du récit. */
export const SPOT_A_VERIFIER = {
  fr: "Le spot a été deviné à partir d'un récit écrit dans un autre alphabet : vérifiez-le avant d'envoyer.",
  en: "The spot was guessed from a story written in another alphabet: please check it before sending.",
  es: "El spot se dedujo de un relato escrito en otro alfabeto: compruébelo antes de enviar.",
  pt: "O spot foi deduzido de um relato escrito noutro alfabeto: verifique-o antes de enviar.",
  ar: "تم تخمين الشاطئ من نص مكتوب بأبجدية أخرى: يرجى التحقق منه قبل الإرسال.",
};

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
  const langue = detecterLangue(text);
  return {
    fiche,
    langue,
    manquants: missingFields(fiche, langue),
    anomalies,
    donnees_sensibles: fiche.symptomes.length ? DONNEES_SENSIBLES : null,
  };
}
