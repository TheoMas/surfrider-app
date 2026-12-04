// Formats, libellés et conversion du brouillon IA partagés avec DocAgent (curl, MCP, page /docagent) :
// une seule source, docagent/src/surf-commun.js (module pur, sans dépendance). Ce fichier n'ajoute que
// les types, pour que le web ne dépende pas de l'inférence TypeScript sur du JavaScript.
import * as commun from "../../docagent/src/surf-commun.js";
import type { Brouillon, NouvelleSession, Session } from "./api/types";

export type Libelle = { cle: string; libelle: string };

export const POLLUTIONS = commun.POLLUTIONS as ReadonlyArray<Libelle>;
export const DISCIPLINES = commun.DISCIPLINES as ReadonlyArray<Libelle>;
export const SYMPTOMES = commun.SYMPTOMES as ReadonlyArray<Libelle>;

export const duree = commun.duree as (min: number | null | undefined) => string;
export const nombre = commun.nombre as (x: number | null | undefined, dec?: number) => string;
export const houle = commun.houle as (m: number | null | undefined, periodeS?: number | null) => string;
export const dateCourte = commun.dateCourte as (iso: string) => string;
export const dateLongue = commun.dateLongue as (iso: string) => string;
export const libelleStatut = commun.libelleStatut as (f: Pick<Session, "source" | "statut">) => string | null;

/** Corps de POST /api/fiches/sessions déduit du brouillon IA, bornes du schéma appliquées (sans spot_id). */
export const versSession = commun.versSession as (fiche: Brouillon["fiche"]) => Partial<NouvelleSession>;

/** Libellé d'une clé (discipline, pollution…), ou la clé elle-même si elle est inconnue. */
export const libelle = (liste: ReadonlyArray<Libelle>, cle: string | null | undefined) =>
  cle ? (liste.find((l) => l.cle === cle)?.libelle ?? cle) : "—";
