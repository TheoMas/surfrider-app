"use client";
// « Mes sessions ».
//  - Connecté : l'historique du compte (/api/compte/historique), toutes les fiches du compte, d'où qu'elles
//    viennent, avec des statistiques perso.
//  - Sans compte : celles de cet appareil (identifiant anonyme stocké dans le navigateur), et un encart qui
//    propose de créer un compte.
// Dans les deux cas, les fiches encore en attente d'envoi dans la file hors ligne s'affichent en tête.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, ErreurApi } from "@/lib/api/navigateur";
import { compteApi, useCompte } from "@/lib/api/compte";
import type { Historique, Session } from "@/lib/api/types";
import { identifiantAppareil } from "@/lib/appareil";
import { enAttente, envoyerTout, retirer, surChangement, type EnvoiEnAttente } from "@/lib/file-envoi";
import { dateCourte, duree, nombre } from "@/lib/format";
import { CarteSession } from "./CarteSession";
import { SymptomesDeclares } from "./Symptomes";
import { Bi, T } from "@/components/i18n/T";
import { dateCourteEn, libelleL, pointDecimal, type Cle } from "@/lib/i18n";
import { useT } from "@/lib/i18n/client";

export function MesSessions() {
  const { compte, charge } = useCompte();
  return (
    <div className="space-y-s5">
      <FileAttente />
      {!charge ? (
        <p className="sf-small"><T k="mes.chargement" /></p>
      ) : compte ? (
        <HistoriqueCompte />
      ) : (
        <>
          <EncartCompte />
          <SessionsAppareil />
        </>
      )}
    </div>
  );
}

/** Fiches remplies hors ligne, qui attendent le réseau (elles partiront avec le cookie du compte, s'il y en a un). */
function FileAttente() {
  const [file, setFile] = useState<EnvoiEnAttente[]>([]);
  useEffect(() => {
    const lire = () => { enAttente().then(setFile); };
    lire();
    return surChangement(lire);
  }, []);
  if (!file.length) return null;
  return (
    <section aria-labelledby="en-attente" className="space-y-s2 rounded-btn border-2 border-sky p-s3">
      <h2 id="en-attente" className="sf-h3"><T k="mes.attente" v={{ n: file.length }} /></h2>
      <ul className="space-y-s2">
        {file.map((e) => (
          <li key={e.client_uuid} className="sf-small">
            <Bi fr={dateCourte(e.fiche.date)} en={dateCourteEn(e.fiche.date)} /> · {e.fiche.spot_id} · {duree(e.fiche.duree_min)}
            {e.erreur && (
              <span className="block text-erreur">
                <T k="mes.refusee" /> {e.erreur}{" "}
                <button type="button" className="min-h-11 underline" onClick={() => retirer(e.client_uuid)}><T k="mes.supprimer" /></button>
              </span>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className="sf-btn sf-btn--ghost" onClick={() => envoyerTout()}><T k="mes.reessayer" /></button>
    </section>
  );
}

function EncartCompte() {
  return (
    <aside aria-labelledby="encart-compte" className="flex flex-col gap-s3 rounded-btn bg-surface p-s3 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-1">
        <h2 id="encart-compte" className="sf-h4"><T k="historique.encart" /></h2>
        <p className="sf-small text-texte-doux"><T k="mes.compte" /></p>
      </div>
      <p className="flex shrink-0 flex-wrap items-center gap-s3">
        <Link href="/inscription?retour=%2Fsessions" className="sf-btn sf-btn--ghost"><T k="historique.encartCreer" /></Link>
        <Link href="/connexion?retour=%2Fsessions" className="sf-small inline-flex min-h-11 items-center"><T k="historique.encartConnexion" /></Link>
      </p>
    </aside>
  );
}

function SessionsAppareil() {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const t = useT();

  const charger = useCallback(() => {
    api
      .mesSessions(identifiantAppareil())
      .then((r) => {
        setSessions(r);
        setErreur(null);
      })
      .catch((e) => setErreur(e instanceof ErreurApi && e.status === 0 ? t("mes.horsLigne") : (e as Error).message));
  }, [t]);

  useEffect(() => {
    charger();
    return surChangement(charger);
  }, [charger]);

  return (
    <>
      {erreur && <p role="status" className="sf-small font-bold">{erreur}</p>}
      {sessions === null && !erreur && <p className="sf-small"><T k="mes.chargement" /></p>}
      {sessions?.length === 0 && <Vide cle="mes.aucune" />}
      {sessions && sessions.length > 0 && (
        <ul className="grid gap-s3 sm:grid-cols-2">
          {sessions.map((s) => <li key={s.id}><CarteSession s={s} /></li>)}
        </ul>
      )}
    </>
  );
}

function Vide({ cle }: { cle: Cle }) {
  return (
    <div className="space-y-s3">
      <p className="sf-texte"><T k={cle} /></p>
      <Link href="/session/nouvelle" className="sf-btn sf-btn--ghost"><T k="mes.premiere" /></Link>
    </div>
  );
}

function HistoriqueCompte() {
  const [h, setH] = useState<Historique | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const t = useT();

  const charger = useCallback(() => {
    compteApi
      .historique()
      .then((r) => {
        setH(r);
        setErreur(null);
      })
      .catch((e) => setErreur(e instanceof ErreurApi && e.status === 0 ? t("mes.horsLigne") : (e as Error).message));
  }, [t]);

  useEffect(() => {
    charger();
    return surChangement(charger); // une fiche de la file vient de partir : elle rejoint l'historique
  }, [charger]);

  if (erreur) return <p role="status" className="sf-small font-bold">{erreur}</p>;
  if (!h) return <p className="sf-small"><T k="historique.chargement" /></p>;
  if (!h.fiches.length) return <Vide cle="historique.aucune" />;

  const st = h.stats;
  const heures = nombre(Math.round((st.minutes / 60) * 10) / 10);
  const pollutions = Object.values(st.pollutions ?? {}).reduce((a, n) => a + n, 0);
  const tuiles: Array<[Cle, string]> = [
    ["historique.statSessions", String(st.sessions)],
    ["historique.statHeures", heures],
    ["historique.statSpots", String(st.spots?.length ?? 0)],
    ["historique.statPollutions", String(pollutions)],
  ];
  const spots = [...(st.spots ?? [])].sort((a, b) => b.sessions - a.sessions);
  const detailPollutions = Object.entries(st.pollutions ?? {}).filter(([, n]) => n > 0);

  return (
    <div className="space-y-s5">
      <section aria-labelledby="stats-perso" className="space-y-s3">
        <h2 id="stats-perso" className="sr-only"><T k="historique.stats" /></h2>
        <dl className="grid grid-cols-2 gap-s3 lg:grid-cols-4">
          {tuiles.map(([cle, v]) => (
            <div key={cle} className="rounded-btn bg-surface p-s3">
              <dt className="sf-caption text-texte-doux"><T k={cle} /></dt>
              <dd className="sf-h2 tabular-nums"><Bi fr={v} en={pointDecimal(v)} /></dd>
            </div>
          ))}
        </dl>
        {(spots.length > 0 || detailPollutions.length > 0) && (
          <div className="grid gap-s3 sm:grid-cols-2">
            {spots.length > 0 && (
              <div>
                <h3 className="sf-caption mb-1"><T k="historique.vosSpots" /></h3>
                <ul className="sf-small space-y-1">
                  {spots.slice(0, 5).map((s) => (
                    <li key={s.id}>
                      <Link href={`/spots/${s.id}`}>{s.nom}</Link>{" "}
                      <span className="text-texte-doux"><T k={s.sessions > 1 ? "historique.nSessions" : "historique.uneSession"} v={{ n: s.sessions }} /></span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {detailPollutions.length > 0 && (
              <div>
                <h3 className="sf-caption mb-1"><T k="historique.vosPollutions" /></h3>
                <ul className="sf-small space-y-1">
                  {detailPollutions.map(([cle, n]) => (
                    <li key={cle}><Bi fr={libelleL("fr", "pollution", cle)} en={libelleL("en", "pollution", cle)} /> : {n}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      <section aria-labelledby="vos-fiches" className="space-y-s3">
        <h2 id="vos-fiches" className="sf-h3"><T k="historique.liste" /></h2>
        <ul className="grid gap-s3 sm:grid-cols-2">
          {h.fiches.map((f) => (
            <li key={f.id} className="flex flex-col">
              <CarteSession s={f} />
              <SymptomesDeclares symptomes={f.symptomes} className="rounded-b-btn border-t border-bordure bg-surface px-s3 py-s2" />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
