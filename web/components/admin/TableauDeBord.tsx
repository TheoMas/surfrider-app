"use client";
// Tableau de bord Surfrider. L'accès est gardé par app/admin/layout.tsx (équipe ou admin, cookie de session) :
// plus de jeton à saisir. Rapport IA pour l'équipe ; export CSV (symptômes compris) et « Marquer vérifiée »
// pour l'admin seulement : cachés pour l'équipe, et refusés par l'API de toute façon.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { api, genererRapport as demanderRapport, urlExportRapport } from "@/lib/api/navigateur";
import { useCompte } from "@/lib/api/compte";
import type { Session, Stats } from "@/lib/api/types";
import { dateCourte, duree, nombre } from "@/lib/format";
import { Bi, T } from "@/components/i18n/T";
import { dateCourteEn, pointDecimal, type Cle } from "@/lib/i18n";
import { useLangue, useT } from "@/lib/i18n/client";
import { BarresVerticales, PollutionParSpot } from "./Graphiques";

const moisCourt = (m: string, l: "fr" | "en") =>
  new Date(`${m}-15T12:00:00Z`).toLocaleDateString(l === "en" ? "en-GB" : "fr-FR", { month: "short", year: "2-digit", timeZone: "UTC" });
const CHAMP = "min-h-11 rounded-btn border-2 border-bordure bg-surface px-s2 text-texte";

export function TableauDeBord() {
  const { compte } = useCompte();
  const admin = compte?.role === "admin";
  const t = useT();
  const langue = useLangue();
  const [stats, setStats] = useState<Stats | null>(null);
  const [spot, setSpot] = useState("");
  const [depuis, setDepuis] = useState("");
  const [inclureNonVerifiees, setInclureNonVerifiees] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [rapport, setRapport] = useState<{ texte: string; id: string | null } | null>(null);
  const [aVerifier, setAVerifier] = useState<Session[] | null>(null);
  const [verification, setVerification] = useState<Record<string, "envoi" | "ok" | string>>({});
  const [occupe, setOccupe] = useState(false);

  useEffect(() => {
    api.stats().then(setStats).catch((e) => setMessage((e as Error).message));
    api
      .sessions({ limit: 100 })
      .then((r) => setAVerifier(r.filter((x) => x.statut === "non_verifiee" && x.source !== "demo")))
      .catch(() => setAVerifier([]));
  }, []);

  const mois = useMemo(() => (stats?.par_mois ?? []).filter((m) => !depuis || m.mois >= depuis), [stats, depuis]);
  const parSpot = useMemo(() => (stats?.par_spot ?? []).filter((s) => !spot || s.id === spot), [stats, spot]);

  async function exporter() {
    setMessage(null);
    try {
      const csv = await api.exportCsv(inclureNonVerifiees);
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: `surfrider-sessions-${new Date().toISOString().slice(0, 10)}.csv` });
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setMessage((e as Error).message);
    }
  }

  /** Rapport Surfrider rédigé par l'IA à partir des fiches (/api/ia/rapport, équipe et admin). */
  async function genererRapport() {
    setOccupe(true);
    setMessage(null);
    try {
      setRapport(await demanderRapport({ depuis: depuis || undefined, spots: spot ? [spot] : undefined }));
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setOccupe(false);
    }
  }

  /** Fiche non vérifiée (curl, MCP) relue par l'admin : elle rejoint l'export et le rapport. */
  async function marquerVerifiee(id: string) {
    setVerification((v) => ({ ...v, [id]: "envoi" }));
    try {
      await api.verifierFiche(id);
      setVerification((v) => ({ ...v, [id]: "ok" }));
    } catch (e) {
      setVerification((v) => ({ ...v, [id]: (e as Error).message }));
    }
  }

  if (!stats) return <p className="sf-small" role="status">{message ?? t("admin.tdb.chargement")}</p>;

  const heures = nombre(spot ? parSpot.reduce((n, s) => n + s.heures, 0) : stats.heures_dans_l_eau);
  const sessions = spot ? parSpot.reduce((n, s) => n + s.sessions, 0) : stats.sessions;
  const tuiles: Array<[Cle, string]> = [
    ["admin.tdb.sessions", String(sessions)],
    ["admin.tdb.heures", heures],
    ["admin.tdb.nonVerifiees", String(stats.non_verifiees)],
  ];
  return (
    <div className="space-y-s6">
      <form className="flex flex-wrap items-end gap-s3" aria-label={t("admin.tdb.filtres")} onSubmit={(e) => e.preventDefault()}>
        <div>
          <label htmlFor="f-spot" className="sf-caption mb-1 block"><T k="admin.tdb.spot" /></label>
          <select id="f-spot" value={spot} onChange={(e) => setSpot(e.target.value)} className={CHAMP}>
            <option value="">{t("admin.tdb.tousSpots")}</option>
            {stats.par_spot.map((s) => <option key={s.id} value={s.id}>{s.nom} · {s.ville}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="f-depuis" className="sf-caption mb-1 block"><T k="admin.tdb.depuis" /></label>
          <input id="f-depuis" type="month" value={depuis} onChange={(e) => setDepuis(e.target.value)} className={CHAMP} />
        </div>
      </form>

      <dl className="grid grid-cols-2 gap-s3 sm:grid-cols-3">
        {tuiles.map(([cle, v]) => (
          <div key={cle} className="rounded-btn bg-mist p-s3">
            <dt className="sf-caption uppercase"><T k={cle} /></dt>
            <dd className="sf-h2 tabular-nums"><Bi fr={v} en={pointDecimal(v)} /></dd>
          </div>
        ))}
      </dl>
      <p className="sf-micro -mt-s4 text-texte-doux">
        <T k={stats.demo ? "admin.tdb.noteDemo" : "admin.tdb.note"} v={{ n: stats.demo ?? 0 }} />
      </p>

      <section aria-labelledby="a-verifier" className="space-y-s3">
        <h2 id="a-verifier" className="sf-h3"><T k="admin.tdb.aVerifier" /></h2>
        {aVerifier === null && <p className="sf-small"><T k="admin.tdb.chargementCourt" /></p>}
        {aVerifier?.length === 0 && <p className="sf-small"><T k="admin.tdb.aucuneAVerifier" /></p>}
        {aVerifier && aVerifier.length > 0 && (
          <ul className="divide-y divide-bordure rounded-btn border-2 border-bordure">
            {aVerifier.map((f) => {
              const v = verification[f.id];
              return (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-s2 p-s2">
                  <span className="sf-small">
                    <Link href={`/sessions/${f.id}`}>{f.spot_nom ?? f.spot_id}</Link> · <Bi fr={dateCourte(f.date)} en={dateCourteEn(f.date)} /> · {duree(f.duree_min)} · <T k="admin.tdb.envoyeePar" v={{ s: f.source }} />
                  </span>
                  {admin && (v === "ok" ? (
                    <span role="status" className="sf-small font-bold"><T k="admin.tdb.verifiee" /></span>
                  ) : (
                    <span className="flex flex-col items-end gap-1">
                      <button type="button" onClick={() => marquerVerifiee(f.id)} disabled={v === "envoi"} className="sf-btn sf-btn--ghost">
                        <T k={v === "envoi" ? "admin.tdb.envoi" : "admin.tdb.marquer"} />
                      </button>
                      {v && v !== "envoi" && <span role="alert" className="sf-micro font-bold text-erreur">{v}</span>}
                    </span>
                  ))}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="g-mois" className="space-y-s2">
        <h2 id="g-mois" className="sf-h3"><T k="admin.tdb.heuresMois" /></h2>
        {mois.length ? (
          <BarresVerticales titre={t("admin.tdb.heuresMois")} unite={t("admin.tdb.unite")} donnees={mois.map((m) => ({ etiquette: moisCourt(m.mois, langue), valeur: m.heures }))} />
        ) : (
          <p className="sf-small"><T k="admin.tdb.rienPeriode" /></p>
        )}
        {spot && <p className="sf-micro text-texte-doux"><T k="admin.tdb.detailMois" /></p>}
      </section>

      <section aria-labelledby="g-pollution" className="space-y-s2">
        <h2 id="g-pollution" className="sf-h3"><T k="admin.tdb.pollutionSpot" /></h2>
        <PollutionParSpot lignes={parSpot.filter((s) => s.dechets + s.eau_trouble + s.odeur + s.mousse_ou_irisation > 0)} />
      </section>

      <section aria-labelledby="g-export" className="space-y-s3 rounded-btn bg-navy p-s4 text-white">
        <h2 id="g-export" className="sf-h3"><T k="admin.tdb.pourSurfrider" /></h2>
        {admin && (
          <label className="flex min-h-11 items-center gap-s2 sf-small">
            <input type="checkbox" className="size-5" checked={inclureNonVerifiees} onChange={(e) => setInclureNonVerifiees(e.target.checked)} />
            <T k="admin.tdb.inclure" />
          </label>
        )}
        <div className="flex flex-wrap gap-s3">
          <button type="button" onClick={genererRapport} disabled={occupe} className="sf-btn sf-btn--white">
            <T k={occupe ? "admin.tdb.redaction" : "admin.tdb.rapport"} />
          </button>
          {admin && <button type="button" onClick={exporter} className="sf-btn sf-btn--white"><T k="admin.tdb.exporter" /></button>}
        </div>
        <p className="sf-micro text-white/80"><T k={admin ? "admin.tdb.exportNote" : "admin.tdb.rapportNote"} /></p>
      </section>

      {message && <p role="alert" className="sf-small font-bold">{message}</p>}
      {rapport && (
        <section aria-labelledby="rapport" className="space-y-s2">
          <h2 id="rapport" className="sf-h3"><T k="admin.tdb.rapportTitre" /></h2>
          {rapport.id ? (
            <p className="flex flex-wrap gap-s3">
              <a href={urlExportRapport(rapport.id, "md")} download className="sf-btn sf-btn--ghost"><T k="admin.tdb.telechargerMd" /></a>
              <a href={urlExportRapport(rapport.id, "json")} download className="sf-btn sf-btn--ghost"><T k="admin.tdb.telechargerJson" /></a>
            </p>
          ) : (
            <p className="sf-micro text-texte-doux"><T k="admin.tdb.exportIndispo" /></p>
          )}
          <pre className="max-h-[480px] overflow-auto whitespace-pre-wrap rounded-btn bg-mist p-s3 sf-small">{rapport.texte}</pre>
        </section>
      )}
    </div>
  );
}
