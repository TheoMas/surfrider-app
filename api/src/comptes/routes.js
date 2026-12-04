// Routes des comptes (montées par server.js après la limite générale, avant /api/fiches) :
//
//   /api/compte  (compteRouter)
//     POST   /inscription           { pseudo, mot_de_passe }      → 201 { compte } + cookie
//     POST   /connexion             { pseudo, mot_de_passe }      → 200 { compte } + cookie ; 401 identifiants
//     POST   /deconnexion                                         → 204, cookie effacé
//     POST   /deconnexion-partout                                 → 204, toutes les sessions du compte
//     GET    /moi                                                 → 200 { compte } | 401
//     POST   /mot-de-passe          { actuel, nouveau }           → 204, les autres sessions sont fermées
//     DELETE /                      { mot_de_passe, fiches }      → 204 ; fiches "anonymiser" | "supprimer"
//     GET    /rattachables          (X-Appareil)                  → { nombre }
//     POST   /rattacher             (X-Appareil)                  → { rattachees }
//     GET    /historique                                          → { fiches, stats }
//     POST   /jeton                 (équipe, admin)               → 201 { jeton, cree_le } (montré une seule fois)
//     DELETE /jeton                                               → 204
//   /api/admin  (adminComptesRouter, rôle admin)
//     GET    /comptes                                             → { comptes: [{ id, pseudo, role, cree_le, derniere_connexion, fiches }] }
//     POST   /comptes               { pseudo, mot_de_passe, role } → 201 { compte }
//     PATCH  /comptes/:id           { role?, mot_de_passe? }      → 200 { compte } (nouveau mot de passe : sessions fermées)
//     DELETE /comptes/:id                                         → 204 (fiches anonymisées)
//
// Erreurs : { error, code } en français (vouvoiement). Codes : invalide, pseudo_pris, identifiants_incorrects,
// connexion_requise, compte_requis, role_insuffisant, mot_de_passe_incorrect, dernier_admin, appareil_invalide,
// introuvable, origine_refusee (anti-CSRF, commun/guard.js), et les 429 des limites ({ error } seul).
import express from "express";
import { z } from "zod";
import { hacherMotDePasse, verifierMotDePasse } from "./secrets.js";
import { comptePublic, PSEUDO_COMPTE, normaliserPseudo, poserCookie, effacerCookie, ROLES } from "./comptes.js";
import { exigerRole, origineDuSite, aLeRole } from "../commun/guard.js";
import { APPAREIL, erreurs } from "../fiches/fiches.js";

const PSEUDO = z.string({ error: "pseudo requis" })
  .transform(normaliserPseudo)
  .pipe(z.string().regex(PSEUDO_COMPTE, "de 3 à 30 caractères : lettres, chiffres, « _ », « . » ou « - »"));
const MOT_DE_PASSE = z.string({ error: "mot de passe requis" }).min(10, "10 caractères au moins").max(200, "200 caractères au plus");
// À la connexion, on ne dit rien de la forme du pseudo (aucune piste) : seulement des chaînes de taille raisonnable.
const ChampConnexion = (nom) => z.string({ error: `${nom} requis` }).min(1, `${nom} requis`).max(200, "200 caractères au plus");

const Inscription = z.object({ pseudo: PSEUDO, mot_de_passe: MOT_DE_PASSE }).strict();
const Connexion = z.object({ pseudo: ChampConnexion("pseudo"), mot_de_passe: ChampConnexion("mot de passe") }).strict();
const ChangementMdp = z.object({ actuel: ChampConnexion("mot de passe actuel"), nouveau: MOT_DE_PASSE }).strict();
const Suppression = z.object({
  mot_de_passe: ChampConnexion("mot de passe"),
  fiches: z.enum(["anonymiser", "supprimer"], { error: "« anonymiser » ou « supprimer »" }),
}).strict();
const CreationAdmin = z.object({ pseudo: PSEUDO, mot_de_passe: MOT_DE_PASSE, role: z.enum(ROLES, { error: "surfeur, equipe ou admin" }) }).strict();
const ModificationAdmin = z.object({ role: z.enum(ROLES, { error: "surfeur, equipe ou admin" }).optional(), mot_de_passe: MOT_DE_PASSE.optional() })
  .strict().refine((m) => m.role !== undefined || m.mot_de_passe !== undefined, "rien à modifier (role ou mot_de_passe)");

const lire = (schema, req, res) => {
  const v = schema.safeParse(req.body && typeof req.body === "object" ? req.body : {});
  if (!v.success) res.status(400).json({ error: "Demande invalide.", code: "invalide", details: erreurs(v.error) });
  return v.success ? v.data : null;
};
const non = (res, status, code, error) => res.status(status).json({ error, code });
const PAS_CONNECTE = "Vous n'êtes pas connecté.";
const PSEUDO_PRIS = "Ce pseudo est déjà pris : choisissez-en un autre.";

/** Il faut un VRAI compte (cookie ou jeton personnel) : ni anonyme, ni jeton maître. Jamais contourné en local. */
function exigerCompte(req, res, next) {
  if (!req.compte) return non(res, 401, "connexion_requise", PAS_CONNECTE);
  if (req.authPar === "maitre") return non(res, 403, "compte_requis", "Le jeton maître n'est pas un compte : connectez-vous avec un compte.");
  next();
}

/** Ouvre une session pour ce compte (ferme celle du cookie précédent s'il y en avait une) et pose le cookie. */
function connecter(comptes, req, res, compte) {
  if (req.sessionConnexion) comptes.fermerSession(req.sessionConnexion);
  const { jeton, dureeMs } = comptes.ouvrirSession(compte, req.get("user-agent"));
  poserCookie(res, jeton, dureeMs);
}

/** Supprimer ou rétrograder le dernier admin laisserait le site sans administrateur. */
const dernierAdmin = (comptes, cible, nouveauRole) => cible.role === "admin" && nouveauRole !== "admin" && comptes.nombreAdmins() <= 1;

export function compteRouter({ comptes, limiteConnexion, limiteInscription }) {
  const r = express.Router();
  r.use(origineDuSite); // anti-CSRF sur toutes les écritures

  r.post("/inscription", limiteInscription, async (req, res) => {
    const d = lire(Inscription, req, res);
    if (!d) return;
    if (comptes.parPseudo(d.pseudo)) return non(res, 409, "pseudo_pris", PSEUDO_PRIS);
    const compte = comptes.creer({ pseudo: d.pseudo, ...(await hacherMotDePasse(d.mot_de_passe)), role: "surfeur" });
    if (!compte) return non(res, 409, "pseudo_pris", PSEUDO_PRIS); // pris pendant le calcul du hash
    connecter(comptes, req, res, compte);
    res.status(201).json({ compte: comptePublic(compte) });
  });

  r.post("/connexion", limiteConnexion, async (req, res) => {
    const d = lire(Connexion, req, res);
    if (!d) return;
    // Pseudo inconnu : même calcul scrypt (compte factice), même réponse, même temps.
    const c = PSEUDO_COMPTE.test(normaliserPseudo(d.pseudo)) ? comptes.parPseudo(d.pseudo) : null;
    const ok = await verifierMotDePasse(d.mot_de_passe, c?.mdp_sel, c?.mdp_hash);
    if (!c || !ok) return non(res, 401, "identifiants_incorrects", "Pseudo ou mot de passe incorrect.");
    connecter(comptes, req, res, c);
    res.json({ compte: comptePublic(c) });
  });

  r.post("/deconnexion", (req, res) => {
    if (req.sessionConnexion) comptes.fermerSession(req.sessionConnexion);
    effacerCookie(res);
    res.status(204).end();
  });

  r.post("/deconnexion-partout", exigerCompte, (req, res) => {
    comptes.fermerSessions(req.compte.id);
    effacerCookie(res);
    res.status(204).end();
  });

  r.get("/moi", (req, res) => (req.compte ? res.json({ compte: req.compte }) : non(res, 401, "connexion_requise", PAS_CONNECTE)));

  r.post("/mot-de-passe", exigerCompte, limiteConnexion, async (req, res) => {
    const d = lire(ChangementMdp, req, res);
    if (!d) return;
    const c = comptes.parId(req.compte.id);
    if (!(await verifierMotDePasse(d.actuel, c?.mdp_sel, c?.mdp_hash)))
      return non(res, 403, "mot_de_passe_incorrect", "Mot de passe actuel incorrect.");
    comptes.changerMotDePasse(c.id, await hacherMotDePasse(d.nouveau));
    comptes.fermerSessions(c.id, { sauf: req.sessionConnexion ?? null }); // les autres appareils sont déconnectés
    res.status(204).end();
  });

  r.delete("/", exigerCompte, limiteConnexion, async (req, res) => {
    const d = lire(Suppression, req, res);
    if (!d) return;
    const c = comptes.parId(req.compte.id);
    if (!(await verifierMotDePasse(d.mot_de_passe, c?.mdp_sel, c?.mdp_hash)))
      return non(res, 403, "mot_de_passe_incorrect", "Mot de passe incorrect.");
    if (dernierAdmin(comptes, c, null))
      return non(res, 409, "dernier_admin", "Vous êtes le dernier administrateur : nommez-en un autre avant de supprimer votre compte.");
    comptes.supprimerCompte(c.id, d.fiches);
    effacerCookie(res);
    res.status(204).end();
  });

  const appareil = (req, res) => {
    const a = req.get("x-appareil");
    if (APPAREIL.safeParse(a).success) return a;
    non(res, 400, "appareil_invalide", "En-tête X-Appareil manquant ou invalide.");
    return null;
  };
  r.get("/rattachables", exigerCompte, (req, res) => {
    const a = appareil(req, res);
    if (a) res.json({ nombre: comptes.rattachables(a) });
  });
  r.post("/rattacher", exigerCompte, (req, res) => {
    const a = appareil(req, res);
    if (a) res.json({ rattachees: comptes.rattacher(req.compte.id, a) });
  });

  r.get("/historique", exigerCompte, (req, res) => res.json(comptes.historique(req.compte.id)));

  r.post("/jeton", exigerCompte, (req, res) => {
    // Strict, même hors mode public : un jeton personnel ouvre des routes d'équipe à curl.
    if (!aLeRole(req, "equipe")) return non(res, 403, "role_insuffisant", "Les jetons personnels sont réservés à l'équipe.");
    const jeton = comptes.creerJetonPersonnel(req.compte.id);
    res.status(201).json({ jeton, cree_le: comptes.parId(req.compte.id).jeton_cree_le });
  });
  r.delete("/jeton", exigerCompte, (req, res) => {
    comptes.supprimerJetonPersonnel(req.compte.id);
    res.status(204).end();
  });

  return r;
}

export function adminComptesRouter({ comptes }) {
  const r = express.Router();
  const admin = exigerRole("admin");
  r.use("/comptes", origineDuSite, admin);

  r.get("/comptes", (req, res) => res.json({ comptes: comptes.lister() }));

  r.post("/comptes", async (req, res) => {
    const d = lire(CreationAdmin, req, res);
    if (!d) return;
    if (comptes.parPseudo(d.pseudo)) return non(res, 409, "pseudo_pris", PSEUDO_PRIS);
    const compte = comptes.creer({ pseudo: d.pseudo, ...(await hacherMotDePasse(d.mot_de_passe)), role: d.role });
    if (!compte) return non(res, 409, "pseudo_pris", PSEUDO_PRIS);
    res.status(201).json({ compte: comptePublic(compte) });
  });

  r.patch("/comptes/:id", async (req, res) => {
    const d = lire(ModificationAdmin, req, res);
    if (!d) return;
    const c = comptes.parId(req.params.id);
    if (!c) return non(res, 404, "introuvable", "Compte introuvable.");
    if (d.role && dernierAdmin(comptes, c, d.role)) return non(res, 409, "dernier_admin", "C'est le dernier administrateur : nommez-en un autre d'abord.");
    if (d.role && d.role !== c.role) comptes.changerRole(c.id, d.role);
    if (d.mot_de_passe) {
      // Réinitialisation par l'admin : ses sessions et son jeton personnel ne valent plus rien.
      comptes.changerMotDePasse(c.id, await hacherMotDePasse(d.mot_de_passe));
      comptes.fermerSessions(c.id);
      comptes.supprimerJetonPersonnel(c.id);
    }
    res.json({ compte: comptePublic(comptes.parId(c.id)) });
  });

  r.delete("/comptes/:id", (req, res) => {
    const c = comptes.parId(req.params.id);
    if (!c) return non(res, 404, "introuvable", "Compte introuvable.");
    if (dernierAdmin(comptes, c, null)) return non(res, 409, "dernier_admin", "C'est le dernier administrateur : nommez-en un autre d'abord.");
    comptes.supprimerCompte(c.id, "anonymiser");
    res.status(204).end();
  });

  return r;
}
