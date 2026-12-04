// Écrans texte de la version terminal : fonctions pures (données → texte), sans Express ni base.
// Règles : 80 colonnes au plus une fois les codes ANSI retirés, cadres en caractères de boîte,
// tout texte venu d'un utilisateur passe par nettoyer() (pas d'injection de séquences de terminal).
// Seule exception aux 80 colonnes : une adresse web seule sur sa ligne, jamais coupée pour rester cliquable.
import { ATTRIBUTION } from "../surf/meteo.js";
import { ACTIVITES } from "../surf/surf-heuristiques.js";
import { duree, nombre, houle, dateCourte, dateLongue, libelleStatut, POLLUTIONS } from "../surf/surf-commun.js";

export { duree }; // formats communs (surf-commun.js) : « 1 h 30 », « 1,5 m », « — », dates fr-FR

export const LARGEUR = 80;
const INTERIEUR = LARGEUR - 6; // « ␣␣│␣ » + contenu + « ␣│ »
const ESC = "\x1b[";
const COULEURS = { gras: "1", dim: "2", rouge: "31", vert: "32", jaune: "33", bleu: "34", magenta: "35", cyan: "36", blanc: "97" };

/** Retire les codes ANSI (pour mesurer la largeur réelle d'une ligne). */
export const sansAnsi = (s) => s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");

/** Retire tout caractère de contrôle (ESC, retour chariot, contrôles C1, inversions bidi) d'un texte utilisateur. */
export const nettoyer = (s) =>
  String(s ?? "")
    .replace(/\x1b\[[0-?]*[ -\/]*[@-~]/g, "") // séquences CSI entières (couleurs, effacement d'écran…)
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?/g, "") // séquences OSC (titre de fenêtre, liens)
    .replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, " ").replace(/ {2,}/g, " ").trim();

/** Largeur d'un caractère dans un terminal : 0 (accent combinant), 2 (idéogramme, émoji) ou 1. */
function colonnes(cp) {
  if (cp >= 0x300 && cp <= 0x36f) return 0;
  if ((cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x1f300 && cp <= 0x1faff) || (cp >= 0x20000 && cp <= 0x3fffd)) return 2;
  return 1;
}
export const largeur = (s) => [...sansAnsi(s)].reduce((n, ch) => n + colonnes(ch.codePointAt(0)), 0);

/** Texte brut coupé (avec « … ») et complété à exactement n colonnes. droite : aligné à droite. */
export function coupe(s, n, { droite = false } = {}) {
  let t = String(s ?? "");
  if (largeur(t) > n) {
    let out = "", w = 0;
    for (const ch of t) {
      const cw = colonnes(ch.codePointAt(0));
      if (w + cw > n - 1) break;
      out += ch; w += cw;
    }
    t = out + "…";
  }
  const reste = " ".repeat(Math.max(0, n - largeur(t)));
  return droite ? reste + t : t + reste;
}

/** Coupe un texte en lignes de n colonnes au plus, aux espaces. */
export function replier(s, n) {
  const lignes = [];
  let l = "";
  for (const mot of nettoyer(s).split(" ")) {
    if (!mot) continue;
    if (l && largeur(l) + 1 + largeur(mot) > n) { lignes.push(l); l = ""; }
    l = l ? `${l} ${mot}` : largeur(mot) > n ? coupe(mot, n).trimEnd() : mot;
  }
  if (l) lignes.push(l);
  return lignes;
}

/** Contexte d'un écran : couleurs (sauf ?plain) et adresse du site pour les exemples. */
export function contexte({ plain = false, site, ex = {} }) {
  const c = (nom, t) => (plain ? t : `${ESC}${COULEURS[nom]}m${t}${ESC}0m`);
  return { c, plain, site, ex };
}

/** Cadre en caractères de boîte, 80 colonnes de large. Les lignes trop longues sont coupées (sans couleur). */
export function cadre({ c }, titre, lignes, { couleur = "bleu" } = {}) {
  const b = (t) => c(couleur, t);
  const t = titre ? coupe(titre, INTERIEUR - 2).trimEnd() : "";
  const haut = t
    ? `  ${b("╭─ ")}${c("gras", t)} ${b("─".repeat(LARGEUR - 7 - largeur(t)) + "╮")}`
    : `  ${b("╭" + "─".repeat(LARGEUR - 4) + "╮")}`;
  const corps = lignes.map((l) => {
    const w = largeur(l);
    const contenu = w > INTERIEUR ? coupe(sansAnsi(l), INTERIEUR) : l + " ".repeat(INTERIEUR - w);
    return `  ${b("│")} ${contenu} ${b("│")}`;
  });
  return [haut, ...corps, `  ${b("╰" + "─".repeat(LARGEUR - 4) + "╯")}`];
}

/** Barre horizontale proportionnelle (huitièmes de bloc pour la précision). */
export function barre(valeur, max, n) {
  if (!max || !valeur) return "";
  const huitiemes = Math.max(1, Math.round((valeur / max) * n * 8));
  return "█".repeat(Math.floor(huitiemes / 8)) + (huitiemes % 8 ? "▏▎▍▌▋▊▉"[(huitiemes % 8) - 1] : "");
}

// ───────────────────────── Formats ─────────────────────────

const POINTS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"];
export const cardinal = (deg) => (deg == null ? "?" : POINTS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16]);
const heureFr = (hhmm) => (hhmm ? hhmm.replace(":", " h ") : "—");

/** Heure (Europe/Paris) d'un horodatage ISO : « 14 h 30 », précédée de la date si ce n'est pas aujourd'hui. */
export function quand(iso, maintenant = new Date()) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const jour = (x) => x.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit" });
  const h = d.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" }).replace(":", " h ");
  return jour(d) === jour(maintenant) ? h : `${jour(d)} à ${h}`;
}

const METEO = [[0, "ciel dégagé"], [3, "nuageux"], [48, "brouillard"], [57, "bruine"], [67, "pluie"], [77, "neige"],
  [82, "averses"], [86, "averses de neige"], [99, "orage"]];
const temps = (code) => (code == null ? null : METEO.find(([max]) => code <= max)?.[1] ?? null);

const houleCourte = (h) => houle(h?.hauteur_m, h?.periode_s);
function couleurHoule(c, h, texte) {
  const m = h?.hauteur_m;
  return m == null ? c("dim", texte) : c(m < 0.5 ? "dim" : m < 1.5 ? "vert" : m < 2.5 ? "jaune" : "rouge", texte);
}

/**
 * Ligne de bas de cadre : heure des conditions (on ne sert jamais une donnée sans dire de quand elle date).
 * Houle et vent viennent de deux API : si leurs heures diffèrent, chacune est donnée. L'alerte se fonde
 * sur la plus ancienne (recu_le).
 */
function heureConditions(c, cond, maintenant = new Date()) {
  if (!cond?.recu_le) return c("dim", "  Conditions pas encore reçues d'Open-Meteo.");
  const ageH = (maintenant - new Date(cond.recu_le)) / 3_600_000;
  const vieux = ageH > 2 ? c("jaune", " (dernières connues, Open-Meteo injoignable)") : "";
  const m = cond.marine_recu_le, v = cond.meteo_recu_le;
  const ecart = m && v && Math.abs(new Date(m) - new Date(v)) > 15 * 60_000;
  const texte = ecart ? `Houle de ${quand(m, maintenant)}, vent de ${quand(v, maintenant)}` : `Conditions de ${quand(cond.recu_le, maintenant)}`;
  const ligne = `  ${c("dim", texte)}${vieux}`;
  return largeur(ligne) <= LARGEUR ? ligne : `  ${c("dim", texte)}\n ${vieux}`; // jamais plus de 80 colonnes
}

const POLLUTION = POLLUTIONS.map((p) => [p.cle, p.libelle.toLowerCase()]);
const pollutionTexte = (p) => POLLUTION.filter(([k]) => p?.[k]).map(([, l]) => l).join(", ");

/**
 * Badge d'une fiche ({ source, statut }) : « démo », « non vérifiée » ou « vérifiée ».
 * court : forme des listes, complétée à 14 colonnes ; sinon le libellé complet (libelleStatut).
 */
function badge(c, f, { court = true } = {}) {
  const lib = libelleStatut(f);
  if (f?.source === "demo") return c("magenta", court ? coupe("◆ démo", 14) : `◆ ${lib}`);
  if (lib) return c("jaune", court ? "● non vérifiée" : `● ${lib}`);
  return c("vert", court ? coupe("✓ vérifiée", 14) : "✓ vérifiée");
}

const exemple = ({ c }, commande) => `  ${c("cyan", commande)}`;

// ───────────────────────── Écrans ─────────────────────────

const VAGUE = "~~~^~~~~^~~~~~^~~~~~~^~~~~~^~~~~~~~~~^~~~~~~~^~~~~~~^~~~~^~~~~~~^~~~~~~^~~~";

/** Commandes : chemin, à quoi ça sert, chemin d'exemple réel (ctx.ex : un spot et une session qui existent). */
export function commandesListe({ ex = {} } = {}) {
  return [
    ["/spots", "les 22 spots, la houle du moment, les sessions du mois", "/spots"],
    ["/spots/<id>", "un spot : houle, vent, marée, pollution, sessions", `/spots/${ex.spot ?? "anglet-les-cavaliers"}`],
    ["/sessions", "les 10 dernières sessions", "/sessions"],
    ["/sessions/<id>", "une fiche (8 premiers caractères de l'identifiant)", `/sessions/${ex.session ?? "<id>"}`],
    ["/stats", "heures dans l'eau et pollution, en barres", "/stats"],
    ["/vague", "une vague qui déferle (moins de 3 s)", "/vague"],
    ["/aide", "toutes les commandes et les valeurs admises", "/aide"],
  ];
}

function commandes(ctx) {
  const { c, site } = ctx;
  const lignes = [];
  commandesListe(ctx).forEach(([chemin, desc, ex], i) => {
    if (i) lignes.push("");
    lignes.push(`${c("gras", coupe(chemin, 16))} ${c("dim", desc)}`);
    lignes.push(c("cyan", `curl ${site}${ex}`));
  });
  return cadre(ctx, "Lire : copiez-collez une commande", lignes);
}

/** Commande curl -d complète (lignes à copier ; la continuation \ marche sous Linux et macOS). */
const commandeSession = ({ site }, spot) => [`curl ${site}/sessions \\`, `  -d "spot=${spot}&duree=90&eau=trouble&dechets=oui"`];
// Même forme que la page /admin/documents du site : en-tête Authorization: Bearer, champ « fichier », /verifier.
const commandeVerifier = ({ site }) => ['curl -H "Authorization: Bearer <jeton>" \\', "  -F fichier=@rapport.pdf \\", `  ${site}/verifier`];

function enregistrer(ctx, spot = ctx.ex?.spot ?? "anglet-les-cavaliers", { detail = false } = {}) {
  const { c } = ctx;
  return cadre(ctx, "Écrire : enregistrer une session", [
    ...commandeSession(ctx, spot).map((l) => c("cyan", l)),
    "",
    c("dim", "La réponse donne votre fiche et son adresse sur le site. Elle reste"),
    c("dim", "« non vérifiée (envoyée depuis un terminal) » jusqu'à relecture."),
    ...(detail ? [] : [c("dim", "Champs et valeurs admises : /aide")]),
  ]);
}

function verifier(ctx) {
  const { c } = ctx;
  return cadre(ctx, "Vérifier un document avec l'IA (réservé à l'équipe)", [
    ...commandeVerifier(ctx).map((l) => c("cyan", l)),
    "",
    c("dim", "<jeton> : jeton personnel, à créer depuis votre compte sur le site."),
    c("dim", "Formats : .txt, .md, .pdf, .docx · 10 Mo au plus · rien n'est conservé."),
    c("dim", "Les agents (analyste, cohérence, fiabilité…) rendent leur verdict ici,"),
    c("dim", "en texte sur 80 colonnes. Comptez de quelques secondes à une minute."),
  ]);
}

function windows(ctx) {
  const { c } = ctx;
  return cadre(ctx, "Sous Windows", [
    `Tapez ${c("gras", "curl.exe")} au lieu de curl : dans PowerShell 5, curl est un alias`,
    "d'Invoke-WebRequest. Écrivez chaque commande sur une ligne, sans les \\.",
    c("cyan", `curl.exe ${ctx.site}/spots`),
    `Caractères illisibles ? Tapez ${c("gras", "chcp 65001")} (UTF-8),`,
    `ou ajoutez ${c("gras", "?plain")} à l'adresse.`,
  ], { couleur: "dim" });
}

const VAGUE_ACCUEIL = VAGUE;

/** Adresses des autres faces : le site web et le MCP. */
function adresses({ c, site }) {
  const une = `  ${c("dim", "Web :")} ${c("cyan", site)} ${c("dim", "· MCP :")} ${c("cyan", "/mcp")}`;
  if (largeur(une) <= LARGEUR) return [une];
  return [`  ${c("dim", "Site web, et /mcp (assistant IA) à la même adresse :")}`, c("cyan", site)];
}

export function accueil(ctx, nom) {
  const { c } = ctx;
  return [
    "",
    `  ${c("bleu", VAGUE_ACCUEIL)}`,
    `  ${c("gras", nettoyer(nom))}  ${c("dim", "· version terminal")}`,
    "",
    "  Racontez votre session : Surfrider App en fait une fiche pour Surfrider.",
    "  Temps passé dans l'eau, fréquentation, pollution observée : toute l'année,",
    "  pas seulement l'été, pour suivre la qualité de l'eau des spots.",
    ...adresses(ctx),
    `  ${c("bleu", VAGUE_ACCUEIL)}`,
    "",
    ...commandes(ctx),
    "",
    ...enregistrer(ctx),
    "",
    ...verifier(ctx),
    "",
    ...windows(ctx),
    "",
    c("dim", "  Sans couleurs : ajoutez ?plain à l'adresse (ex. /spots?plain)."),
    "",
  ].join("\n");
}

export const CHAMPS = [
  ["spot", "identifiant du spot, voir /spots", "obligatoire"],
  ["duree", "minutes dans l'eau, de 1 à 600", "obligatoire"],
  ["date", "AAAA-MM-JJ, aujourd'hui par défaut", ""],
  ["discipline", ACTIVITES.join(", "), ""],
  ["eau", "claire ou trouble", ""],
  ["dechets", "oui ou non", ""],
  ["odeur", "oui ou non", ""],
  ["mousse", "oui ou non (mousse ou irisation)", ""],
  ["pseudo", "40 caractères au plus", ""],
];

export function champs(ctx) {
  const { c } = ctx;
  const lignes = [];
  for (const [k, d, o] of CHAMPS) {
    replier(d, 46).forEach((t, i) => lignes.push(`${c("cyan", coupe(i ? "" : k, 11))} ${coupe(t, 46)} ${c("dim", i ? "" : o)}`));
  }
  return cadre(ctx, "Champs de POST /sessions", [
    ...lignes,
    "",
    c("dim", "Tout autre champ est refusé, avec un exemple. Pas de symptômes par curl :"),
    c("dim", "ils demandent un consentement explicite, sur le site web."),
  ]);
}

export function aide(ctx, nom, { inconnu } = {}) {
  const { c } = ctx;
  return [
    "",
    inconnu
      ? `  ${c("jaune", `Écran inconnu : ${coupe(nettoyer(inconnu), 60).trimEnd()}`)}  ${c("dim", "voici les commandes.")}`
      : `  ${c("gras", `${nettoyer(nom)} : aide`)}`,
    "",
    ...commandes(ctx),
    "",
    ...enregistrer(ctx, undefined, { detail: true }),
    "",
    ...champs(ctx),
    "",
    ...verifier(ctx),
    "",
    ...windows(ctx),
    "",
    c("dim", "  Sans couleurs : ajoutez ?plain à l'adresse. Accueil : /"),
    "",
  ].join("\n");
}

export function ecranSpots(ctx, spots, maintenant = new Date()) {
  const { c, site } = ctx;
  const entete = c("dim", `${coupe("Identifiant (→ /spots/<id>)", 28)}  ${coupe("Ville", 18)}  ${coupe("Houle", 12)}  ${coupe("Sessions", 10, { droite: true })}`);
  const lignes = spots.map((s) => {
    const h = s.conditions?.houle;
    return `${c("cyan", coupe(s.id, 28))}  ${coupe(nettoyer(s.ville), 18)}  ${couleurHoule(c, h, coupe(houleCourte(h), 12))}  ${coupe(s.sessions_du_mois, 10, { droite: true })}`;
  });
  const recent = spots.map((s) => s.conditions).filter((x) => x?.recu_le).sort((a, b) => (a.recu_le < b.recu_le ? 1 : -1))[0];
  return [
    "",
    ...cadre(ctx, `Spots · ${spots.length}`, [entete, ...lignes, "", c("dim", "Sessions : nombre de sessions ce mois-ci. Houle : hauteur · période.")]),
    heureConditions(c, recent, maintenant),
    `  ${c("dim", ATTRIBUTION)}`,
    "",
    `  ${c("gras", "Un spot")}`,
    exemple(ctx, `curl ${site}/spots/${spots[0]?.id ?? "<id>"}`),
    "",
  ].join("\n");
}

function lignesSessions(ctx, sessions, { avecSpot = true } = {}) {
  const { c } = ctx;
  if (!sessions.length) return [c("dim", "Aucune session pour l'instant.")];
  const out = [];
  for (const s of sessions) {
    const lieu = avecSpot ? `${nettoyer(s.spot_nom)} · ${nettoyer(s.ville)}` : nettoyer(s.discipline ?? "");
    out.push(`${c("cyan", s.id.slice(0, 8))}  ${coupe(dateCourte(s.date), 8)}  ${coupe(lieu, 26)}  ${coupe(duree(s.duree_min), 7, { droite: true })}  ${badge(c, s)}`);
    const detail = [avecSpot && s.discipline, s.pseudo && nettoyer(s.pseudo), pollutionTexte(s.pollution) && `pollution : ${pollutionTexte(s.pollution)}`]
      .filter(Boolean).join(" · ");
    if (detail) out.push(c("dim", `          ${coupe(detail, INTERIEUR - 10).trimEnd()}`));
  }
  return out;
}

export function ecranSessions(ctx, sessions) {
  const { c, site } = ctx;
  return [
    "",
    ...cadre(ctx, "Dernières sessions", lignesSessions(ctx, sessions)),
    c("dim", "  « non vérifiée » : envoyée depuis un terminal, pas encore relue par l'équipe."),
    c("dim", "  « démo » : fiche de démonstration, hors des statistiques et des exports."),
    "",
    `  ${c("gras", "Une fiche")} ${c("dim", "(les 8 premiers caractères de l'identifiant suffisent)")}`,
    exemple(ctx, `curl ${site}/sessions/${sessions[0]?.id.slice(0, 8) ?? "<id>"}`),
    "",
  ].join("\n");
}

function lignesConditions(ctx, cond) {
  const { c } = ctx;
  if (!cond) return [c("dim", "Pas encore de conditions pour ce spot.")];
  const l = (k, v) => `${c("dim", coupe(k, 15))} ${v}`;
  const dir = (d) => (d == null ? "" : ` · du ${cardinal(d)} (${d}°)`);
  const out = [];
  if (cond.houle) out.push(l("Houle", `${couleurHoule(c, cond.houle, houleCourte(cond.houle))}${dir(cond.houle.direction_deg)}`));
  if (cond.houle_fond) out.push(l("Houle de fond", `${houleCourte(cond.houle_fond)}${dir(cond.houle_fond.direction_deg)}`));
  if (cond.vent) out.push(l("Vent", `${nombre(cond.vent.vitesse_kmh, 0)} km/h, rafales ${nombre(cond.vent.rafales_kmh, 0)}${dir(cond.vent.direction_deg)}`));
  const t = [cond.eau_c != null && `eau ${nombre(cond.eau_c)} °C`, cond.air_c != null && `air ${nombre(cond.air_c)} °C`, temps(cond.code_meteo)].filter(Boolean);
  if (t.length) out.push(l("Température", t.join(" · ")));
  if (cond.maree?.pleine_mer || cond.maree?.basse_mer)
    out.push(l("Marée", `pleine mer ${heureFr(cond.maree.pleine_mer)} · basse mer ${heureFr(cond.maree.basse_mer)} ${c("dim", "(indicatif)")}`));
  return out;
}

export function ecranSpot(ctx, spot, maintenant = new Date()) {
  const { c } = ctx;
  const n = spot.sessions_comptees ?? spot.dernieres_sessions.length; // fiches de démo non comptées
  const qualite = spot.qualite_officielle
    ? `${c("gras", nettoyer(spot.qualite_officielle))} ${c("dim", "(prélèvements officiels, saison balnéaire)")}`
    : c("dim", "non renseignée");
  const max = Math.max(1, ...Object.values(spot.pollution_signalee));
  const pollution = n
    ? POLLUTION.map(([k, lib]) => {
      const v = spot.pollution_signalee[k] ?? 0;
      return `${coupe(lib, 18)} ${c(v ? "jaune" : "dim", coupe(barre(v, max, 40) || "·", 40))} ${coupe(`${v}/${n}`, 6, { droite: true })}`;
    })
    : [c("dim", "Aucune session comptée : rien de signalé pour l'instant.")];
  return [
    "",
    ...cadre(ctx, `${nettoyer(spot.nom)} · ${nettoyer(spot.ville)}`, [
      `${c("dim", coupe("Identifiant", 15))} ${c("cyan", spot.id)}`,
      `${c("dim", coupe("Qualité eau", 15))} ${qualite}`,
      "",
      ...lignesConditions(ctx, spot.conditions),
    ]),
    heureConditions(c, spot.conditions, maintenant),
    `  ${c("dim", ATTRIBUTION)}`,
    "",
    ...cadre(ctx, `Pollution signalée · ${n} dernière${n > 1 ? "s" : ""} session${n > 1 ? "s" : ""}`, pollution, { couleur: "magenta" }),
    "",
    ...cadre(ctx, "Dernières sessions", lignesSessions(ctx, spot.dernieres_sessions, { avecSpot: false })),
    "",
    ...enregistrer(ctx, spot.id),
    "",
  ].join("\n");
}

/** Fiche complète, sans symptômes (ils ne sont jamais dans le sérialiseur public). */
export function ecranSession(ctx, s, { titre = "Fiche de session", urlWeb } = {}) {
  const { c } = ctx;
  const l = (k, v) => `${c("dim", coupe(k, 15))} ${v}`;
  const freq = Object.entries(s.frequentation ?? {}).filter(([, v]) => v != null)
    .map(([k, v]) => `${v} ${k.replace("bateaux_", "bateaux de ").replace("_", " ")}`).join(", ");
  const produits = (s.produits ?? []).filter((p) => p !== "aucun").map((p) => p.replaceAll("_", " ")).join(", ");
  const horaire = s.heure_debut && s.heure_fin ? ` de ${heureFr(s.heure_debut)} à ${heureFr(s.heure_fin)}` : "";
  const lignes = [
    l("Spot", `${nettoyer(s.spot_nom)} · ${nettoyer(s.ville)} ${c("dim", `(${s.spot_id})`)}`),
    l("Date", `${dateLongue(s.date)}${horaire}`),
    l("Durée", duree(s.duree_min)),
    s.discipline && l("Discipline", s.discipline),
    s.pseudo && l("Pseudo", nettoyer(s.pseudo)),
    freq && l("Fréquentation", freq),
    produits && l("Produits", produits),
    l("Pollution", pollutionTexte(s.pollution) ? c("jaune", pollutionTexte(s.pollution)) : c("dim", "rien de signalé")),
    ...(s.pollution?.dechets_description ? replier(s.pollution.dechets_description, INTERIEUR - 16).map((t, i) => l(i ? "" : "Déchets vus", t)) : []),
    ...(s.pollution?.autre ? replier(s.pollution.autre, INTERIEUR - 16).map((t, i) => l(i ? "" : "Autre pollution", t)) : []),
    ...(s.commentaire ? replier(s.commentaire, INTERIEUR - 16).map((t, i) => l(i ? "" : "Commentaire", t)) : []),
    s.conditions?.houle && l("Conditions", `houle ${houleCourte(s.conditions.houle)}${s.conditions.vent ? `, vent ${nombre(s.conditions.vent.vitesse_kmh, 0)} km/h` : ""}`),
    l("Statut", badge(c, s, { court: false })),
    l("Identifiant", c("cyan", s.id)),
  ].filter(Boolean);
  const out = ["", ...cadre(ctx, titre, lignes)];
  if (s.conditions?.houle || s.conditions?.vent) out.push(`  ${c("dim", ATTRIBUTION)}`);
  if (urlWeb) out.push(`  ${c("gras", "Sur le web")}`, c("cyan", urlWeb));
  out.push("");
  return out.join("\n");
}

export function ecranStats(ctx, st) {
  const { c } = ctx;
  const ligneBarre = (lib, v, max, val, couleur) => `${coupe(lib, 22)} ${c(couleur, coupe(barre(v, max, 40) || "·", 40))} ${coupe(val, 9, { droite: true })}`;
  const spots = st.par_spot.slice().sort((a, b) => b.minutes - a.minutes).slice(0, 10);
  const maxH = Math.max(0, ...spots.map((s) => s.minutes));
  const totaux = Object.fromEntries(POLLUTION.map(([k]) => [k, st.par_spot.reduce((n, s) => n + (s[k] ?? 0), 0)]));
  const maxP = Math.max(0, ...Object.values(totaux));
  const mois = st.par_mois.slice(-12);
  const maxM = Math.max(0, ...mois.map((m) => m.sessions));
  const vide = [c("dim", "Pas encore de session.")];
  return [
    "",
    ...cadre(ctx, "En chiffres", [
      `${c("gras", coupe(String(st.sessions), 8, { droite: true }))}  sessions enregistrées`,
      `${c("gras", coupe(nombre(st.heures_dans_l_eau), 8, { droite: true }))}  heures passées dans l'eau`,
      `${c("jaune", coupe(String(st.non_verifiees), 8, { droite: true }))}  ${c("dim", "dont non vérifiées (envoyées depuis un terminal), comptées")}`,
      ...(st.demo ? [`${c("magenta", coupe(String(st.demo), 8, { droite: true }))}  ${c("dim", "fiches de démo, jamais comptées dans ces chiffres")}`] : []),
    ]),
    "",
    ...cadre(ctx, "Heures dans l'eau par spot", spots.length
      ? spots.map((s) => ligneBarre(nettoyer(s.nom), s.minutes, maxH, `${nombre(s.heures)} h`, "cyan"))
      : vide),
    "",
    ...cadre(ctx, "Signalements de pollution", st.sessions
      ? POLLUTION.map(([k, lib]) => ligneBarre(lib, totaux[k], maxP, String(totaux[k]), "magenta"))
      : vide, { couleur: "magenta" }),
    "",
    ...cadre(ctx, "Sessions par mois", mois.length
      ? mois.map((m) => ligneBarre(m.mois, m.sessions, maxM, String(m.sessions), "vert"))
      : vide),
    c("dim", "  Toute l'année : les prélèvements officiels, eux, s'arrêtent après l'été."),
    "",
  ].join("\n");
}

/** Liste des spots en deux colonnes (spot inconnu). */
export function listeSpots(ctx, ids) {
  const { c } = ctx;
  const lignes = [];
  for (let i = 0; i < ids.length; i += 2) lignes.push(`${c("cyan", coupe(ids[i], 36))} ${c("cyan", coupe(ids[i + 1] ?? "", 36))}`);
  return cadre(ctx, "Spots connus", lignes);
}

export function erreur(ctx, titre, details = [], suite = []) {
  const { c } = ctx;
  const lignes = details.flatMap((d) => replier(d, 74).map((t, i) => `  ${i ? " " : c("dim", "·")} ${t}`));
  return ["", `  ${c("jaune", titre)}`, ...lignes, "", ...suite, ""].join("\n");
}

// ───────────────────────── /verifier ─────────────────────────

const ko = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} ko` : `${nombre(n / 1024 / 1024)} Mo`);

/** Usage de /verifier (GET, ou POST sans fichier). */
export function aideVerifier(ctx) {
  return ["", ...verifier(ctx), "", ...windows(ctx), ""].join("\n");
}

export function enteteVerification(ctx, doc) {
  const { c } = ctx;
  return [
    "",
    `  ${c("gras", "Vérification de")} ${c("cyan", coupe(nettoyer(doc.nom) || "document", 40).trimEnd())} ${c("dim", `· ${doc.caracteres.toLocaleString("fr-FR")} caractères`)}`,
    doc.tronque ? `  ${c("jaune", `Document long : seuls les ${doc.limite.toLocaleString("fr-FR")} premiers caractères sont vérifiés.`)}` : null,
    c("dim", "  Les agents travaillent (de quelques secondes à une minute)…"),
    "",
  ].filter((l) => l !== null).join("\n") + "\n";
}

/** Une ligne par agent terminé, au fil de l'eau. */
export function ligneAgent(ctx, e) {
  const { c } = ctx;
  const ok = e.mode === "ia";
  const etat = ok ? c("vert", "✓") : e.mode === "annulé" ? c("dim", "×") : c("jaune", "~");
  const detail = ok ? `${nombre((e.ms ?? 0) / 1000)} s` : e.mode === "annulé" ? "annulé" : "sans modèle (règles simples)";
  return `  ${etat} ${coupe(e.label ?? e.agent, 14)} ${c("dim", detail)}\n`;
}

const couleurScore = (x) => (x >= 70 ? "vert" : x >= 45 ? "jaune" : "rouge");

export function ecranVerdict(ctx, report) {
  const { c } = ctx;
  const r = report.results ?? {};
  const out = [""];
  const f = r.fiabilite;
  if (f) {
    const inc = f.incertitude_points != null ? ` ± ${f.incertitude_points}` : "";
    const lignes = [
      `${c(couleurScore(f.score_global), c("gras", `${f.score_global}/100${inc}`))}  ${c("gras", nettoyer(f.verdict))}`,
      "",
      // Note moyenne de deux avis : souvent une demie (4,5) ; virgule française, jamais coupée.
      ...(f.criteres ?? []).map((k) => `${coupe(nettoyer(k.nom), 38)} ${c("cyan", coupe(barre(k.score, 10, 20) || "·", 20))} ${coupe(`${nombre(k.score, Number.isInteger(k.score) ? 0 : 1)}/10`, 7, { droite: true })}${k.ecart >= 3 ? c("jaune", " ≠") : ""}`),
      ...(f.avis_independants === 2 ? ["", c("dim", "Deux avis indépendants ; ≠ : les deux modèles divergent sur ce critère.")] : []),
    ];
    out.push(...cadre(ctx, "Fiabilité", lignes));
  }
  const k = r.coherence;
  if (k) {
    const lignes = [`${c(couleurScore(k.score_coherence), c("gras", `${k.score_coherence}/100`))}  ${k.problemes?.length ? `${k.problemes.length} problème(s) relevé(s)` : "aucun problème confirmé"}`];
    for (const p of (k.problemes ?? []).slice(0, 6)) {
      const couleur = p.gravite === "haute" ? "rouge" : p.gravite === "moyenne" ? "jaune" : "dim";
      lignes.push("", `${c(couleur, "●")} ${c("gras", nettoyer(String(p.type ?? "").replace(/_/g, " ")))} ${c("dim", `(${nettoyer(p.gravite)})`)}`);
      for (const t of replier(p.explication, 70)) lignes.push(`  ${t}`);
      if (p.extrait) for (const t of replier(`« ${p.extrait} »`, 70).slice(0, 2)) lignes.push(c("dim", `  ${t}`));
    }
    out.push("", ...cadre(ctx, "Cohérence", lignes));
  }
  const s = r.synthese;
  if (s) {
    const lignes = [...replier(s.tldr, 74).map((t) => c("gras", t))];
    if (s.points_cles?.length) lignes.push("", ...s.points_cles.slice(0, 5).flatMap((x) => replier(x, 72).map((t, i) => `${i ? " " : c("cyan", "·")} ${t}`)));
    out.push("", ...cadre(ctx, "En bref", lignes));
  }
  const corr = r.correcteur?.corrections?.length;
  if (corr != null) out.push(c("dim", `  Correcteur : ${corr} correction(s) de langue proposée(s), détail sur le site.`));
  const runs = Object.values(report.runs ?? {});
  if (runs.some((x) => x.mode !== "ia"))
    out.push(c("jaune", "  Mode dégradé : des agents ont tourné sans modèle, avec des règles simples."));
  out.push(c("dim", "  Verdict indicatif, à recouper. Détail des agents sur le site :"), c("cyan", `  ${ctx.site}/admin/documents`), "");
  return out.join("\n");
}

// ───────────────────────── /vague ─────────────────────────

const HAUTEUR_VAGUE = 7;
/** Image n de la vague (lignes de 76 colonnes) : une houle sinusoïdale qui avance, avec écume. */
export function imageVague(n, { c }) {
  const L = 76, lignes = [];
  for (let y = 0; y < HAUTEUR_VAGUE; y++) {
    let l = "";
    for (let x = 0; x < L; x++) {
      const crete = 3 + Math.round(2.6 * Math.sin((x + n * 3) / 7) + Math.sin((x - n * 2) / 3.1) * 0.6);
      l += y < crete ? " " : y === crete ? ((x + n) % 5 === 0 ? "^" : "~") : y === crete + 1 ? "≈" : "░";
    }
    lignes.push(`  ${y <= 2 ? c("blanc", l) : y <= 4 ? c("cyan", l) : c("bleu", l)}`);
  }
  return lignes;
}
export const VAGUE_IMAGES = 24;
export const VAGUE_PAS_MS = 110; // 24 × 110 ms ≈ 2,6 s
export const VAGUE_HAUTEUR = HAUTEUR_VAGUE;
