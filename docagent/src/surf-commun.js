// Vocabulaire et formats communs à toutes les faces de Surfrider App : site web (Next), écrans curl,
// serveur MCP et page /docagent. Module PUR : aucun import, ni node:*, ni process, ni appel à un modèle.
// Le web l'importe en relatif (../../docagent/src/surf-commun.js) : une seule définition des clés,
// des libellés et des formats (virgule décimale, « 1 h 30 », « — » pour une valeur absente, dates fr-FR).

// ───────────────────────── Vocabulaire ─────────────────────────

/** Pollutions observées (cases à cocher) : mêmes clés que le schéma zod de POST /api/fiches/sessions. */
export const POLLUTIONS = [
  { cle: "dechets", libelle: "Déchets" },
  { cle: "eau_trouble", libelle: "Eau trouble" },
  { cle: "odeur", libelle: "Odeur" },
  { cle: "mousse_ou_irisation", libelle: "Mousse ou irisation" },
];

/** Disciplines : mêmes clés que ACTIVITES (surf-heuristiques.js) et que le champ « discipline » d'une fiche. */
export const DISCIPLINES = [
  { cle: "surf", libelle: "Surf" },
  { cle: "bodyboard", libelle: "Bodyboard" },
  { cle: "longboard", libelle: "Longboard" },
  { cle: "kitesurf", libelle: "Kitesurf" },
  { cle: "windsurf", libelle: "Windsurf" },
  { cle: "wingfoil", libelle: "Wingfoil" },
  { cle: "paddle", libelle: "Paddle" },
  { cle: "natation", libelle: "Natation" },
  { cle: "plongee", libelle: "Plongée" },
  { cle: "autre", libelle: "Autre" },
];

/**
 * Symptômes (données de santé, RGPD art. 9) : clés finales, communes au récit (heuristiques, modèle),
 * à la déclaration POST /api/fiches/sessions/:id/symptomes et à l'export.
 */
export const SYMPTOMES = [
  { cle: "gastro", libelle: "Troubles digestifs" },
  { cle: "irritation", libelle: "Irritation de la peau" },
  { cle: "conjonctivite", libelle: "Conjonctivite, yeux irrités" },
  { cle: "orl", libelle: "Otite, nez ou gorge (ORL)" },
  { cle: "autre", libelle: "Autre" },
];

// ───────────────────────── Formats ─────────────────────────

const VIDE = "—";
const fini = (x) => typeof x === "number" && Number.isFinite(x);

/** Durée en minutes : 90 → « 1 h 30 », 60 → « 1 h », 45 → « 45 min », absente → « — ». */
export function duree(min) {
  if (!fini(min) || min < 0) return VIDE;
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, "0")}` : `${h} h`;
}

/** Nombre à virgule : 1.5 → « 1,5 », 2 → « 2 » (dec = 1), absent → « — ». */
export function nombre(x, dec = 1) {
  if (!fini(x)) return VIDE;
  const p = 10 ** dec;
  const v = Math.round(x * p) / p;
  return (Number.isInteger(v) ? String(v) : v.toFixed(dec)).replace(".", ",").replace(/^-0$/, "0");
}

/** Houle : (1.5, 11) → « 1,5 m · 11 s », (1.5) → « 1,5 m », hauteur absente → « — ». */
export function houle(m, periodeS) {
  if (!fini(m)) return VIDE;
  return fini(periodeS) ? `${nombre(m)} m · ${Math.round(periodeS)} s` : `${nombre(m)} m`;
}

const enDate = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ""));
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12));
  return d.getUTCMonth() === +m[2] - 1 ? d : null; // 2026-02-31 : refusée
};

/** « 2026-12-04 » → « 4 déc. » ; absente ou invalide → « — ». */
export function dateCourte(iso) {
  const d = enDate(iso);
  return d ? d.toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "short" }) : VIDE;
}

/** « 2026-12-04 » → « 4 décembre 2026 » ; absente ou invalide → « — ». */
export function dateLongue(iso) {
  const d = enDate(iso);
  return d ? d.toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }) : VIDE;
}

/** Badge d'une fiche : « démo », « non vérifiée (envoyée depuis un terminal) », ou null (fiche vérifiée). */
export function libelleStatut(f) {
  if (f?.source === "demo") return "démo";
  if (f?.statut === "non_verifiee") return "non vérifiée (envoyée depuis un terminal)";
  return null;
}

// ───────────────────────── Brouillon IA → fiche ─────────────────────────

const entierBorne = (v, min, max) => (fini(v) ? Math.min(max, Math.max(min, Math.round(v))) : null);
const texteBorne = (v, max) => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const PERSONNES = ["baigneurs", "pratiquants"];
const BATEAUX = ["bateaux_peche", "bateaux_loisir", "bateaux_voile"];
const CLES_DISCIPLINES = new Set(DISCIPLINES.map((d) => d.cle));
const CLES_POLLUTIONS = POLLUTIONS.map((p) => p.cle);

/**
 * Brouillon de fiche rendu par le récit (FicheSchema de surf.js : spot, activite, duree_minutes, remarques…)
 * → corps valide pour POST /api/fiches/sessions. Textes tronqués (descriptions 200, commentaire 1000),
 * entiers arrondis et bornés (bateaux 0..500, personnes 0..5000), duree_min entier 1..600.
 * Les symptômes ne sont JAMAIS repris (déclaration à part, avec consentement).
 * extra : { spot_id, pseudo } quand l'appelant les connaît (spot retrouvé, pseudo saisi).
 */
export function versSession(fiche, extra = {}) {
  const f = fiche ?? {};
  const out = {};
  const spot_id = extra.spot_id ?? f.spot_id;
  if (spot_id) out.spot_id = spot_id;
  if (typeof f.date === "string" && f.date) out.date = f.date;
  if (HHMM.test(f.heure_debut ?? "")) out.heure_debut = f.heure_debut;
  if (HHMM.test(f.heure_fin ?? "")) out.heure_fin = f.heure_fin;
  const min = f.duree_min ?? f.duree_minutes;
  if (fini(min) && min > 0) out.duree_min = entierBorne(min, 1, 600);
  const discipline = f.discipline ?? f.activite;
  if (CLES_DISCIPLINES.has(discipline)) out.discipline = discipline;

  const freq = {};
  for (const k of PERSONNES) { const v = entierBorne(f.frequentation?.[k], 0, 5000); if (v !== null) freq[k] = v; }
  for (const k of BATEAUX) { const v = entierBorne(f.frequentation?.[k], 0, 500); if (v !== null) freq[k] = v; }
  if (Object.keys(freq).length) out.frequentation = freq;

  if (Array.isArray(f.produits) && f.produits.length) out.produits = [...new Set(f.produits.filter((p) => typeof p === "string"))].slice(0, 10);

  const pol = {};
  for (const k of CLES_POLLUTIONS) if (typeof f.pollution?.[k] === "boolean") pol[k] = f.pollution[k];
  for (const k of ["dechets_description", "autre"]) { const t = texteBorne(f.pollution?.[k], 200); if (t) pol[k] = t; }
  if (Object.keys(pol).length) out.pollution = pol;

  const commentaire = texteBorne(f.commentaire ?? f.remarques, 1000);
  if (commentaire) out.commentaire = commentaire;
  const pseudo = texteBorne(extra.pseudo ?? f.pseudo, 40);
  if (pseudo) out.pseudo = pseudo;
  return out;
}

// ───────────────────────── Spot désigné par un récit ─────────────────────────

const strip = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const MOTS_VIDES = new Set(["le", "la", "les", "l", "du", "de", "des", "d", "plage", "a", "au", "aux"]);
/** Nom de spot sans articles ni « plage » : « Les Cavaliers » → « cavaliers ». */
const coeur = (nom) => strip(nom).split(" ").filter((m) => !MOTS_VIDES.has(m)).join(" ");

/**
 * Spot désigné par un nom et/ou une ville → { id, spot } ou { candidats } (liste à proposer).
 * Si le nom et la ville se contredisent (« la Grande Plage d'Anglet »), on ne devine pas : on demande.
 * Utilisé tel quel par le MCP (qui a besoin des candidats) ; trouverSpot en est la version courte.
 */
export function rechercherSpot(spots, { spot, ville } = {}) {
  const liste = Array.isArray(spots) ? spots : [];
  const s = strip(spot);
  // Ville absente mais citée dans le nom (« Grande Plage d'Anglet ») : on la reprend, pour voir la contradiction.
  const v = strip(ville) || [...new Set(liste.map((x) => strip(x.ville)))].find((vi) => vi && ` ${s} `.includes(` ${vi} `)) || "";
  const candidats = (xs) => ({ candidats: [...new Map(xs.map((x) => [x.id, { id: x.id, nom: x.nom, ville: x.ville }])).values()] });
  const trouve = (x) => ({ id: x.id, spot: x });
  const memeVille = v ? liste.filter((x) => strip(x.ville) === v || strip(x.ville).includes(v)) : [];
  if (s) {
    const parNom = liste.filter((x) => strip(x.nom) === s || strip(x.id) === s || strip(x.nom).includes(s) || s.includes(strip(x.nom))
      || (coeur(x.nom) && ` ${s} `.includes(` ${coeur(x.nom)} `)));
    const dansVille = memeVille.length ? parNom.filter((x) => memeVille.includes(x)) : parNom;
    if (dansVille.length === 1) return trouve(dansVille[0]);
    if (parNom.length && memeVille.length && !dansVille.length) return candidats([...parNom, ...memeVille]); // contradiction
    if (parNom.length === 1) return trouve(parNom[0]); // ville inconnue de la base : le nom suffit
    if (dansVille.length > 1) return candidats(dansVille);
  }
  if (memeVille.length === 1) return trouve(memeVille[0]);
  return candidats(memeVille.length ? memeVille : liste);
}

/**
 * Spot connu désigné par un texte → le spot, ou null s'il n'y en a pas un seul de probable.
 * texte : un nom (« les Cavaliers », « Grande Plage d'Anglet ») ou { spot|nom, ville } tirés du récit.
 * Même algorithme pour le web (hors ligne) et le MCP.
 */
export function trouverSpot(texte, spots) {
  const q = texte && typeof texte === "object" ? { spot: texte.spot ?? texte.nom ?? null, ville: texte.ville ?? null } : { spot: texte ?? null, ville: null };
  if (!strip(q.spot) && !strip(q.ville)) return null;
  return rechercherSpot(spots, q).spot ?? null;
}
