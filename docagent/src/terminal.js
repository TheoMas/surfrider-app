// Version terminal (défi « curl-moi ça ») : texte sur 80 colonnes, UTF-8, sans HTML, sans modèle d'IA.
// NPM envoie ici les requêtes dont le User-Agent commence par curl ou wget. DocAgent fait la même
// distinction de son côté (utile en local, sans NPM) mais seulement HORS de /api et /mcp : le healthcheck
// (wget /api/fiches/spots) et un jury qui teste l'API avec curl reçoivent bien du JSON.
//
// Phase 1 : l'accueil (éliminatoire) et l'aide. Les écrans /spots, /sessions, /stats… viennent ensuite
// (piste terminal), en lisant les mêmes fonctions que /api/fiches.
import express from "express";

export const LARGEUR = 80;
const ESC = "\x1b[";
const couleurs = { gras: "1", dim: "2", bleu: "34", cyan: "36", vert: "32", jaune: "33", reset: "0" };

/** Le client est-il un terminal ? (User-Agent curl ou wget) */
export const estTerminal = (req) => /^(curl|wget)\//i.test(req.get("user-agent") || "");

/** Chemins qui ne sont jamais des écrans texte : l'API reste en JSON pour tout le monde. */
const horsTerminal = (p) => /^\/(api|mcp)(\/|$)/.test(p);

/** Retire les codes ANSI (pour mesurer la largeur réelle d'une ligne). */
export const sansAnsi = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");

export function ecran(req) {
  const plain = "plain" in req.query;
  const c = (nom, t) => (plain ? t : `${ESC}${couleurs[nom]}m${t}${ESC}0m`);
  return { c, plain };
}

// Nom de l'appli : encore à trancher par l'équipe, réglable sans toucher au code.
const NOM = () => process.env.DOCAGENT_APP_NOM || "Fiches de session Surfrider";

function accueil(req) {
  const { c } = ecran(req);
  const hote = `${req.protocol}://${req.get("host")}`;
  const cmd = (chemin, desc) => `  ${c("cyan", chemin.padEnd(14))}${desc}`;
  const vague = c("bleu", "  ~~~^~~~~^~~~~~^~~~~~~^~~~~~^~~~~~~~~~^~~~~~~~^~~~~~~^~~~~^~~~~~~^~~~~~~^~~~");
  return [
    "",
    vague,
    `  ${c("gras", NOM())}`,
    "",
    "  Les surfeurs racontent leur session, l'appli en fait une fiche pour Surfrider.",
    "  Temps passé dans l'eau, fréquentation, pollution observée : toute l'année,",
    "  pas seulement l'été, pour suivre la qualité de l'eau des spots.",
    vague,
    "",
    `  ${c("gras", "Commandes")} (à ajouter après l'adresse du site)`,
    cmd("/spots", "les spots et la houle (bientôt)"),
    cmd("/sessions", "les dernières sessions (bientôt)"),
    cmd("/stats", "heures dans l'eau, pollution (bientôt)"),
    cmd("/aide", "toutes les commandes"),
    "",
    `  ${c("gras", "Exemple")}`,
    `  ${c("cyan", `curl ${hote}/aide`)}`,
    "",
    `  ${c("gras", "Enregistrer une session")} (bientôt)`,
    `  ${c("cyan", `curl ${hote}/sessions \\`)}`,
    `  ${c("cyan", `  -d "spot=anglet-les-cavaliers&duree=90&eau=trouble"`)}`,
    "",
    c("dim", "  Sans couleurs : ajouter ?plain à l'adresse."),
    "",
  ].join("\n");
}

function aide(req, { inconnu } = {}) {
  const { c } = ecran(req);
  return [
    "",
    inconnu ? `  ${c("jaune", `Écran inconnu : ${req.path}`)}` : `  ${c("gras", `${NOM()} : aide`)}`,
    "",
    "  /              accueil",
    "  /spots         les spots (bientôt)",
    "  /sessions      les dernières sessions (bientôt)",
    "  /stats         heures dans l'eau et pollution (bientôt)",
    "  /aide          cette aide",
    "",
    c("dim", "  Ajouter ?plain pour un affichage sans couleurs."),
    "",
  ].join("\n");
}

/** Routeur des écrans texte. À monter AVANT express.static : sinon curl / recevrait la page de démo HTML. */
export function terminalRouter(limiteGenerale) {
  const r = express.Router();
  r.use((req, res, next) => (estTerminal(req) && !horsTerminal(req.path) ? limiteGenerale(req, res, next) : next("router")));
  r.use((req, res, next) => {
    res.set({ "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", Vary: "User-Agent" });
    next();
  });
  r.get("/", (req, res) => res.send(accueil(req)));
  r.get("/aide", (req, res) => res.send(aide(req)));
  r.use((req, res) => res.status(404).send(aide(req, { inconnu: true })));
  return r;
}
