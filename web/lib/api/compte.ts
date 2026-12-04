"use client";
// Comptes, côté NAVIGATEUR : appels /api/compte/* et /api/admin/comptes*, et le hook useCompte().
// Le cookie de session (surf_session, HttpOnly) part tout seul : même origine. Rien n'est gardé dans le
// navigateur à part l'état en mémoire de la page ; un autre onglet est prévenu par un simple signal localStorage.
import { useSyncExternalStore } from "react";
import { appel, ErreurApi } from "./navigateur";
import type { Compte, CompteAdmin, Historique, Role } from "./types";

export type { Compte };

const json = (corps: unknown): RequestInit => ({ body: JSON.stringify(corps) });
const avecAppareil = (appareil: string): RequestInit => ({ headers: { "X-Appareil": appareil } });

export const compteApi = {
  inscription: (pseudo: string, mot_de_passe: string) =>
    appel<{ compte: Compte }>("/api/compte/inscription", { method: "POST", ...json({ pseudo, mot_de_passe }) }),
  connexion: (pseudo: string, mot_de_passe: string) =>
    appel<{ compte: Compte }>("/api/compte/connexion", { method: "POST", ...json({ pseudo, mot_de_passe }) }),
  deconnexion: () => appel<void>("/api/compte/deconnexion", { method: "POST" }),
  deconnexionPartout: () => appel<void>("/api/compte/deconnexion-partout", { method: "POST" }),
  moi: () => appel<{ compte: Compte }>("/api/compte/moi", { cache: "no-store" }),
  motDePasse: (actuel: string, nouveau: string) =>
    appel<void>("/api/compte/mot-de-passe", { method: "POST", ...json({ actuel, nouveau }) }),
  supprimer: (mot_de_passe: string, fiches: "anonymiser" | "supprimer") =>
    appel<void>("/api/compte", { method: "DELETE", ...json({ mot_de_passe, fiches }) }),
  rattachables: (appareil: string) => appel<{ nombre: number }>("/api/compte/rattachables", avecAppareil(appareil)),
  rattacher: (appareil: string) => appel<{ rattachees: number }>("/api/compte/rattacher", { method: "POST", ...avecAppareil(appareil) }),
  historique: () => appel<Historique>("/api/compte/historique", { cache: "no-store" }),
  /** Jeton personnel (équipe, admin) : affiché UNE fois, remplace le précédent. */
  creerJeton: () => appel<{ jeton: string; cree_le: string }>("/api/compte/jeton", { method: "POST" }),
  revoquerJeton: () => appel<void>("/api/compte/jeton", { method: "DELETE" }),
};

export const adminApi = {
  comptes: () => appel<{ comptes: CompteAdmin[] }>("/api/admin/comptes", { cache: "no-store" }),
  creer: (pseudo: string, mot_de_passe: string, role: Role) =>
    appel<unknown>("/api/admin/comptes", { method: "POST", ...json({ pseudo, mot_de_passe, role }) }),
  modifier: (id: string, modif: { role?: Role; mot_de_passe?: string }) =>
    appel<{ compte: Compte }>(`/api/admin/comptes/${encodeURIComponent(id)}`, { method: "PATCH", ...json(modif) }),
  supprimer: (id: string) => appel<void>(`/api/admin/comptes/${encodeURIComponent(id)}`, { method: "DELETE" }),
};

// ── État de connexion partagé par toute la page ──
type Etat = { compte: Compte | null; charge: boolean };
let etat: Etat = { compte: null, charge: false };
let enCours: Promise<void> | null = null;
let premiereLecture = false;
const abonnes = new Set<() => void>();
const SIGNAL = "sf-compte-change"; // localStorage : prévient les autres onglets (aucune donnée de compte stockée)

function publier(suivant: Etat) {
  etat = suivant;
  abonnes.forEach((f) => f());
}

/** Relit /api/compte/moi. 401 = anonyme ; hors ligne ou panne : on garde ce qu'on savait. */
export function rafraichirCompte(): Promise<void> {
  enCours ??= compteApi
    .moi()
    .then((r) => publier({ compte: r.compte, charge: true }))
    .catch((e) => publier({ compte: e instanceof ErreurApi && (e.status === 401 || e.status === 403) ? null : etat.compte, charge: true }))
    .finally(() => { enCours = null; });
  return enCours;
}

/** À appeler après connexion, inscription, déconnexion ou suppression du compte. */
export function compteAChange(compte?: Compte | null) {
  if (compte !== undefined) publier({ compte, charge: true });
  try { localStorage.setItem(SIGNAL, String(Date.now())); } catch { /* navigation privée */ }
  return rafraichirCompte();
}

function abonner(rappel: () => void) {
  abonnes.add(rappel);
  if (!premiereLecture) {
    premiereLecture = true;
    rafraichirCompte();
  }
  const surStockage = (e: StorageEvent) => { if (e.key === SIGNAL) rafraichirCompte(); };
  window.addEventListener("storage", surStockage);
  return () => {
    abonnes.delete(rappel);
    window.removeEventListener("storage", surStockage);
  };
}

const SERVEUR: Etat = { compte: null, charge: false };

/**
 * Compte connecté (ou null) et `charge` : true une fois /api/compte/moi lu (false pendant le premier chargement).
 * Se met à jour après connexion ou déconnexion (compteAChange), y compris dans les autres onglets.
 */
export function useCompte(): { compte: Compte | null; charge: boolean } {
  return useSyncExternalStore(abonner, () => etat, () => SERVEUR);
}

/** Rôle au moins équipe (équipe ou admin). */
export const estEquipe = (c: Pick<Compte, "role"> | null | undefined) => c?.role === "equipe" || c?.role === "admin";

/** Adresse de retour sûre après connexion : un chemin du site, jamais une autre origine. */
export function retourSur(brut: string | null | undefined, defaut = "/sessions") {
  if (!brut || !brut.startsWith("/") || brut.startsWith("//") || brut.startsWith("/\\")) return defaut;
  if (brut.startsWith("/connexion") || brut.startsWith("/inscription")) return defaut;
  return brut;
}

// Règles du contrat (affichées sur /inscription et vérifiées avant l'envoi ; l'API les vérifie aussi).
export const PSEUDO_RE = /^[\p{L}\p{N}_.-]{3,30}$/u;
export const MDP_MIN = 10;
export const MDP_MAX = 200;
