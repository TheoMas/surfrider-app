"use client";
// « Mes sessions » : celles de cet appareil (identifiant anonyme stocké dans le navigateur), plus les
// fiches encore en attente d'envoi dans la file hors ligne.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, ErreurApi } from "@/lib/api/navigateur";
import type { Session } from "@/lib/api/types";
import { identifiantAppareil } from "@/lib/appareil";
import { enAttente, envoyerTout, retirer, surChangement, type EnvoiEnAttente } from "@/lib/file-envoi";
import { dateCourte, duree } from "@/lib/format";
import { CarteSession } from "./CarteSession";
import { Bi, T } from "@/components/i18n/T";
import { dateCourteEn } from "@/lib/i18n";
import { useT } from "@/lib/i18n/client";

export function MesSessions() {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [file, setFile] = useState<EnvoiEnAttente[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const t = useT();

  // Lecture de la file et des sessions : l'état n'est mis à jour que dans les callbacks des promesses.
  const charger = useCallback(() => {
    enAttente().then(setFile);
    api
      .mesSessions(identifiantAppareil())
      .then((r) => {
        setSessions(r);
        setErreur(null);
      })
      .catch((e) =>
        setErreur(e instanceof ErreurApi && e.status === 0 ? t("mes.horsLigne") : (e as Error).message),
      );
  }, [t]);

  useEffect(() => {
    charger();
    return surChangement(charger);
  }, [charger]);

  return (
    <div className="space-y-s5">
      {file.length > 0 && (
        <section aria-labelledby="en-attente" className="space-y-s2 rounded-btn border-2 border-sky p-s3">
          <h2 id="en-attente" className="sf-h3"><T k="mes.attente" v={{ n: file.length }} /></h2>
          <ul className="space-y-s2">
            {file.map((e) => (
              <li key={e.client_uuid} className="sf-small">
                <Bi fr={dateCourte(e.fiche.date)} en={dateCourteEn(e.fiche.date)} /> · {e.fiche.spot_id} · {duree(e.fiche.duree_min)}
                {e.erreur && (
                  <span className="block text-erreur">
                    <T k="mes.refusee" /> {e.erreur}{" "}
                    <button type="button" className="underline" onClick={() => retirer(e.client_uuid)}><T k="mes.supprimer" /></button>
                  </span>
                )}
              </li>
            ))}
          </ul>
          <button type="button" className="sf-btn sf-btn--ghost" onClick={() => envoyerTout()}><T k="mes.reessayer" /></button>
        </section>
      )}

      {erreur && <p role="status" className="sf-small font-bold">{erreur}</p>}
      {sessions === null && !erreur && <p className="sf-small"><T k="mes.chargement" /></p>}
      {sessions?.length === 0 && (
        <div className="space-y-s3">
          <p className="sf-texte"><T k="mes.aucune" /></p>
          <Link href="/session/nouvelle" className="sf-btn sf-btn--a11y"><T k="mes.premiere" /></Link>
        </div>
      )}
      {sessions && sessions.length > 0 && (
        <ul className="grid gap-s3 sm:grid-cols-2">
          {sessions.map((s) => <li key={s.id}><CarteSession s={s} /></li>)}
        </ul>
      )}
    </div>
  );
}
