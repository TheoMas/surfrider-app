// File d'envoi hors ligne (IndexedDB via Dexie) : une fiche remplie sans réseau attend ici, avec son
// client_uuid, et part au retour du réseau. L'API est idempotente par client_uuid : renvoyer une
// fiche déjà reçue ne crée jamais de doublon.
// Comptes : rien à ajouter. L'envoi (api.creerSession) est un fetch de même origine, donc avec le cookie de
// session (credentials "same-origin" par défaut) : une fiche partie de la file au retour du réseau est
// rattachée au compte connecté À CE MOMENT-LÀ (et à l'appareil par appareil_id, comme avant).
"use client";
import Dexie, { type EntityTable } from "dexie";
import { api, ErreurApi } from "./api/navigateur";
import type { NouvelleSession, Session } from "./api/types";

export type EnvoiEnAttente = {
  client_uuid: string;
  fiche: NouvelleSession;
  cree_le: string;
  tentatives: number;
  erreur: string | null; // refus définitif du serveur (fiche invalide) : gardée pour que l'utilisateur la voie
};

const db = new Dexie("surf-fiches") as Dexie & { envois: EntityTable<EnvoiEnAttente, "client_uuid"> };
db.version(1).stores({ envois: "client_uuid, cree_le" });

const ecouteurs = new Set<() => void>();
const prevenir = () => ecouteurs.forEach((f) => f());
export const surChangement = (f: () => void) => {
  ecouteurs.add(f);
  return () => { ecouteurs.delete(f); };
};

export async function mettreEnFile(fiche: NouvelleSession & { client_uuid: string }) {
  await db.envois.put({ client_uuid: fiche.client_uuid, fiche: { ...fiche, source: "pwa" }, cree_le: new Date().toISOString(), tentatives: 0, erreur: null });
  prevenir();
}

export const enAttente = () => db.envois.orderBy("cree_le").toArray();

export async function retirer(client_uuid: string) {
  await db.envois.delete(client_uuid);
  prevenir();
}

let enCours: Promise<number> | null = null;

/** Envoie tout ce qui attend. Renvoie le nombre de fiches envoyées. S'arrête au premier souci réseau. */
export function envoyerTout(): Promise<number> {
  enCours ??= (async () => {
    let envoyees = 0;
    try {
      for (const e of await enAttente()) {
        if (e.erreur) continue;
        try {
          await api.creerSession({ ...e.fiche, client_uuid: e.client_uuid });
          await db.envois.delete(e.client_uuid);
          envoyees++;
        } catch (err) {
          // 400 (fiche invalide) et 413 (fiche trop volumineuse) : la renvoyer telle quelle échouerait toujours.
          const definitif = err instanceof ErreurApi && (err.status === 400 || err.status === 413);
          await db.envois.update(e.client_uuid, {
            tentatives: e.tentatives + 1,
            erreur: definitif ? [err.message, ...(err as ErreurApi).details].join(" · ") : null,
          });
          if (!definitif) break; // réseau ou limite atteinte : on réessaiera plus tard
        }
      }
    } finally {
      enCours = null;
      prevenir();
    }
    return envoyees;
  })();
  return enCours;
}

/** Envoie une fiche tout de suite si possible, sinon la met en file. */
export async function envoyerOuMettreEnFile(fiche: NouvelleSession & { client_uuid: string }): Promise<{ session?: Session; enFile: boolean }> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    await mettreEnFile(fiche);
    return { enFile: true };
  }
  try {
    return { session: await api.creerSession(fiche), enFile: false };
  } catch (e) {
    // Pas de réseau, ou serveur indisponible (502/503/504 de NPM) : la fiche attend dans le téléphone.
    if (e instanceof ErreurApi && (e.status === 0 || e.status >= 500)) {
      await mettreEnFile(fiche);
      return { enFile: true };
    }
    throw e;
  }
}
