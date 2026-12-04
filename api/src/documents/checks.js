// Vérifications déterministes : ce que les modèles de langage ratent (le benchmark l'a montré)
// et qu'un calcul tranche avec certitude. « Les maths là où l'IA se trompe. »
//
//   - jour de la semaine incohérent avec la date   (« mardi 12 décembre 2026 » → samedi)
//   - multiplication fausse                         (« 3 licences à 200 € : 500 € »)
//   - total différent de la somme des lignes        (lignes = 1 000 €, « Total HT : 1 100 € »)
//   - pourcentage faux                              (« TVA 20 % : 230 € » sur 1 100 €)
//   - TTC ≠ HT + TVA
//   - dates dans le mauvais ordre                   (échéance avant émission, inscriptions après l'événement)
//   - horaires d'un programme qui reculent           (« 20h00 questions, 19h45 cocktail »)
//
// Chaque constat a `keys` : des mots qui l'identifient, pour retirer les doublons venant du modèle.

const MOIS = { janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12 };
const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const strip = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
const money = (s) => Number(String(s).replace(/[\s  ]/g, "").replace(",", "."));
const eur = (n) => `${n.toLocaleString("fr-FR")} €`;
const near = (a, b) => Math.abs(a - b) < 0.011;

function finding(type, gravite, extrait, explication, suggestion, keys) {
  return { type, gravite, extrait, explication, suggestion, source: null, verifie_par: "calcul", confirme: true, keys };
}

/** Toutes les dates du texte avec leur position : 12/12/2026, 2026-12-12, 12 décembre 2026. */
function dates(text) {
  const out = [];
  const add = (i, raw, d, m, y) => {
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCMonth() === m - 1) out.push({ i, raw, date });
  };
  for (const x of text.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)) add(x.index, x[0], +x[1], +x[2], +x[3]);
  for (const x of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) add(x.index, x[0], +x[3], +x[2], +x[1]);
  for (const x of strip(text).matchAll(/\b(\d{1,2})(?:er)? (janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre) (\d{4})\b/gi))
    add(x.index, text.slice(x.index, x.index + x[0].length), +x[1], MOIS[x[2].toLowerCase()], +x[3]);
  return out.sort((a, b) => a.i - b.i);
}

function lineOf(text, index) {
  const start = text.lastIndexOf("\n", index) + 1;
  const end = text.indexOf("\n", index);
  return text.slice(start, end < 0 ? undefined : end).trim();
}

export function runChecks(text) {
  const found = [];
  const flat = strip(text).toLowerCase();
  const allDates = dates(text);

  // 1. Jour de la semaine
  for (const d of allDates) {
    const before = flat.slice(Math.max(0, d.i - 12), d.i);
    const m = before.match(/(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\s+(le\s+)?$/);
    if (!m) continue;
    const real = JOURS[d.date.getUTCDay()];
    if (m[1] !== real) {
      found.push(finding("incoherence", "moyenne", `${m[1]} ${d.raw}`,
        `Le ${d.raw} est un ${real}, pas un ${m[1]}.`, `Corriger le jour (${real}) ou la date.`, [m[1], d.raw.split(/[ /-]/)[0], real]));
    }
  }

  // 2. Multiplications : « 3 licences à 200 € l'unité : 500 € » ou « 3 × 200 € = 500 € »
  const lines = text.split("\n");
  const lineFixes = []; // corrections de lignes, pour expliquer un total faux par une ligne fausse
  for (const line of lines) {
    const m =
      line.match(/(\d+)\s+[^:=\n]*?\sà\s+(\d[\d\s .,]*)\s*€[^:=\n]*[:=]\s*(\d[\d\s .,]*)\s*€/) ||
      line.match(/(\d+)\s*[x×*]\s*(\d[\d\s .,]*)\s*€?\s*=\s*(\d[\d\s .,]*)\s*€/);
    if (!m) continue;
    const [q, pu, total] = [money(m[1]), money(m[2]), money(m[3])];
    if (q > 1 && !near(q * pu, total)) {
      lineFixes.push({ delta: q * pu - total, index: found.length });
      found.push(finding("incoherence", "haute", line.replace(/^[-*]\s*/, "").trim(),
        `${q} × ${eur(pu)} = ${eur(q * pu)}, pas ${eur(total)}.`, `Corriger le montant de la ligne (${eur(q * pu)}).`, [String(pu), String(total)]));
    }
  }

  // 3. Totaux : lignes « - … : X € » avant « Total HT », puis TVA et TTC
  const amountOf = (re) => { const l = lines.find((x) => re.test(strip(x).toLowerCase())); const m = l?.match(/(\d[\d\s .,]*)\s*€\s*$/); return m ? { line: l.trim(), v: money(m[1]) } : null; };
  const ht = amountOf(/^\s*total\s*h\.?t\.?\b/);
  const tva = amountOf(/^\s*t\.?v\.?a\.?\b/);
  const ttc = amountOf(/^\s*total\s*t\.?t\.?c\.?\b/);
  if (ht) {
    const htIndex = lines.findIndex((l) => l.trim() === ht.line);
    const items = lines.slice(0, htIndex).filter((l) => /^\s*[-*•]/.test(l)).map((l) => l.match(/(\d[\d\s .,]*)\s*€\s*$/)).filter(Boolean).map((m) => money(m[1]));
    const sum = items.reduce((a, b) => a + b, 0);
    const explique = lineFixes.find((f) => near(sum + f.delta, ht.v));
    if (explique) {
      // La ligne fausse explique l'écart : un seul constat, plus précis.
      found[explique.index].explication += ` Avec la bonne valeur, le total HT de ${eur(ht.v)} devient juste.`;
    } else if (items.length >= 2 && !near(sum, ht.v)) {
      found.push(finding("incoherence", "haute", ht.line,
        `La somme des lignes fait ${eur(sum)}, mais le total HT annoncé est ${eur(ht.v)}.`, "Vérifier les montants des lignes ou le total.", [String(sum), String(ht.v)]));
    }
    const rate = tva?.line.match(/(\d+(?:[.,]\d+)?)\s*%/);
    if (tva && rate && !near((ht.v * money(rate[1])) / 100, tva.v)) {
      const exp = Math.round(ht.v * money(rate[1])) / 100;
      found.push(finding("incoherence", "haute", tva.line, `${rate[1]} % de ${eur(ht.v)} font ${eur(exp)}, pas ${eur(tva.v)}.`, `Corriger la TVA (${eur(exp)}).`, [String(tva.v), String(exp)]));
    }
    if (tva && ttc && !near(ht.v + tva.v, ttc.v)) {
      found.push(finding("incoherence", "haute", ttc.line, `HT + TVA = ${eur(ht.v + tva.v)}, mais le TTC annoncé est ${eur(ttc.v)}.`, "Corriger le total TTC.", [String(ttc.v), String(ht.v + tva.v)]));
    }
  }

  // 4. Ordre des dates
  const dateNear = (re) => {
    for (const d of allDates) if (re.test(strip(lineOf(text, d.i)).toLowerCase())) return d;
    return null;
  };
  const fmt = (d) => d.raw;
  const emission = dateNear(/(emis|emission|etabli)/);
  const echeance = dateNear(/echeance/);
  if (emission && echeance && echeance.date < emission.date) {
    found.push(finding("incoherence", "haute", `échéance ${fmt(echeance)} / émission ${fmt(emission)}`,
      `La date d'échéance (${fmt(echeance)}) est antérieure à la date d'émission (${fmt(emission)}).`, "Corriger la date d'échéance.", [fmt(echeance), fmt(emission)]));
  }
  const evenement = dateNear(/(aura lieu|se tiendra|a lieu|se deroulera)/);
  const limite = dateNear(/(inscription|date limite|jusqu'au)/);
  if (evenement && limite && limite !== evenement && limite.date > evenement.date) {
    found.push(finding("incoherence", "moyenne", lineOf(text, limite.i),
      `Les inscriptions se terminent le ${fmt(limite)}, après l'événement du ${fmt(evenement)}.`, "Avancer la date limite d'inscription.", [fmt(limite), "inscription"]));
  }

  // 5. Programme : horaires qui reculent sur une même ligne
  for (const line of lines) {
    const times = [...line.matchAll(/\b(\d{1,2})\s*h\s*(\d{2})?\b/g)].map((m) => ({ raw: m[0], min: +m[1] * 60 + (+m[2] || 0) }));
    for (let i = 1; i < times.length; i++) {
      if (times.length >= 3 && times[i].min < times[i - 1].min) {
        found.push(finding("incoherence", "faible", line.trim(),
          `Le programme revient en arrière : ${times[i].raw} après ${times[i - 1].raw}.`, "Remettre les étapes dans l'ordre chronologique.", [times[i].raw.replace(/\s/g, "")]));
        break;
      }
    }
  }
  return found;
}

const normKey = (s) => strip(String(s)).toLowerCase().replace(/[\s  ]/g, "");

/**
 * Fusionne les constats calculés avec ceux du modèle : un problème du modèle qui parle
 * du même point (tous les `keys` présents) est retiré, le constat calculé faisant foi.
 */
export function mergeFindings(calcul, modele) {
  const restants = modele.filter((p) => {
    const t = normKey(`${p.extrait} ${p.explication}`);
    return !calcul.some((c) => c.keys.every((k) => t.includes(normKey(k))));
  });
  return [...calcul.map(({ keys, ...c }) => c), ...restants];
}
