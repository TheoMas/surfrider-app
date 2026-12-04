"use client";
// Tableau de bord Surfrider, derrière le jeton admin de DocAgent (gardé dans l'onglet seulement,
// sessionStorage). Les agrégats sont publics, mais l'export (symptômes inclus) exige le jeton.
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { api, ErreurApi, genererRapport as demanderRapport, urlExportRapport } from "@/lib/api/navigateur";
import type { Session, Stats } from "@/lib/api/types";
import { dateCourte, duree, nombre } from "@/lib/format";
import { BarresVerticales, PollutionParSpot } from "./Graphiques";

const CLE = "surf.jeton-admin";
const moisCourt = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("fr-FR", { month: "short", year: "2-digit", timeZone: "UTC" });

export function TableauDeBord() {
  // Jeton gardé dans l'onglet (sessionStorage) ; null côté serveur. Une connexion ou déconnexion le remplace.
  const jetonStocke = useSyncExternalStore(() => () => {}, () => sessionStorage.getItem(CLE), () => null);
  const [jetonLocal, setJeton] = useState<string | null | undefined>(undefined);
  const jeton = jetonLocal === undefined ? jetonStocke : jetonLocal;
  const [saisie, setSaisie] = useState("");
  const [erreurJeton, setErreurJeton] = useState<string | null>(null);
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
    if (!jeton) return;
    api.stats().then(setStats).catch((e) => setMessage((e as Error).message));
    api
      .sessions({ limit: 100 })
      .then((r) => setAVerifier(r.filter((x) => x.statut === "non_verifiee" && x.source !== "demo")))
      .catch(() => setAVerifier([]));
  }, [jeton]);

  /** Vérifie le jeton par une route légère (204 si valide), sans télécharger l'export. */
  async function connexion(e: React.FormEvent) {
    e.preventDefault();
    setErreurJeton(null);
    try {
      await api.pingAdmin(saisie.trim());
      sessionStorage.setItem(CLE, saisie.trim());
      setJeton(saisie.trim());
    } catch (err) {
      setErreurJeton(err instanceof ErreurApi && (err.status === 401 || err.status === 403) ? "Jeton refusé. Vérifiez-le et réessayez." : err instanceof ErreurApi ? err.message : "Vérification impossible.");
    }
  }

  const mois = useMemo(() => (stats?.par_mois ?? []).filter((m) => !depuis || m.mois >= depuis), [stats, depuis]);
  const parSpot = useMemo(() => (stats?.par_spot ?? []).filter((s) => !spot || s.id === spot), [stats, spot]);

  async function exporter() {
    if (!jeton) return;
    setMessage(null);
    try {
      const csv = await api.exportCsv(jeton, inclureNonVerifiees);
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: `surfrider-sessions-${new Date().toISOString().slice(0, 10)}.csv` });
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setMessage((e as Error).message);
    }
  }

  /** Rapport Surfrider rédigé par DocAgent à partir des fiches (piste IA : /api/ia/rapport). */
  async function genererRapport() {
    if (!jeton) return;
    setOccupe(true);
    setMessage(null);
    try {
      setRapport(await demanderRapport(jeton, { depuis: depuis || undefined, spots: spot ? [spot] : undefined }));
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setOccupe(false);
    }
  }

  /** Fiche non vérifiée (curl, MCP) relue par l'équipe : elle rejoint l'export et le rapport. */
  async function marquerVerifiee(id: string) {
    if (!jeton) return;
    setVerification((v) => ({ ...v, [id]: "envoi" }));
    try {
      await api.verifierFiche(id, jeton);
      setVerification((v) => ({ ...v, [id]: "ok" }));
    } catch (e) {
      setVerification((v) => ({ ...v, [id]: (e as Error).message }));
    }
  }

  if (!jeton)
    return (
      <form onSubmit={connexion} className="max-w-md space-y-s3">
        <label htmlFor="jeton" className="sf-caption block">Jeton admin</label>
        <input id="jeton" type="password" autoComplete="off" value={saisie} onChange={(e) => setSaisie(e.target.value)}
          className="min-h-11 w-full rounded-btn border-2 border-bordure px-s2" aria-invalid={!!erreurJeton} />
        {erreurJeton && <p role="alert" className="sf-small font-bold text-erreur">{erreurJeton}</p>}
        <button type="submit" disabled={!saisie.trim()} className="sf-btn sf-btn--a11y">Ouvrir le tableau de bord</button>
        <p className="sf-micro text-texte-doux">Réservé à l&apos;équipe et à Surfrider. Le jeton reste dans cet onglet.</p>
      </form>
    );

  if (!stats) return <p className="sf-small">{message ?? "Chargement des statistiques…"}</p>;

  const heures = spot ? parSpot.reduce((t, s) => t + s.heures, 0) : stats.heures_dans_l_eau;
  const sessions = spot ? parSpot.reduce((t, s) => t + s.sessions, 0) : stats.sessions;
  return (
    <div className="space-y-s6">
      <form className="flex flex-wrap items-end gap-s3" aria-label="Filtres" onSubmit={(e) => e.preventDefault()}>
        <div>
          <label htmlFor="f-spot" className="sf-caption mb-1 block">Spot</label>
          <select id="f-spot" value={spot} onChange={(e) => setSpot(e.target.value)} className="min-h-11 rounded-btn border-2 border-bordure px-s2">
            <option value="">Tous les spots</option>
            {stats.par_spot.map((s) => <option key={s.id} value={s.id}>{s.nom} · {s.ville}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="f-depuis" className="sf-caption mb-1 block">Depuis</label>
          <input id="f-depuis" type="month" value={depuis} onChange={(e) => setDepuis(e.target.value)} className="min-h-11 rounded-btn border-2 border-bordure px-s2" />
        </div>
      </form>

      <dl className="grid grid-cols-2 gap-s3 sm:grid-cols-3">
        {[["Sessions", String(sessions)], ["Heures dans l'eau", nombre(heures)], ["Non vérifiées", String(stats.non_verifiees)]].map(([n, v]) => (
          <div key={n} className="rounded-btn bg-mist p-s3">
            <dt className="sf-caption uppercase">{n}</dt>
            <dd className="sf-h2 tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="sf-micro -mt-s4 text-texte-doux">
        Ces chiffres incluent les fiches non vérifiées (envoyées depuis un terminal) et excluent les fiches de démo
        {stats.demo != null ? ` (${stats.demo} fiche${stats.demo > 1 ? "s" : ""} de démo)` : ""}.
      </p>

      <section aria-labelledby="a-verifier" className="space-y-s3">
        <h2 id="a-verifier" className="sf-h3">Fiches à vérifier</h2>
        {aVerifier === null && <p className="sf-small">Chargement…</p>}
        {aVerifier?.length === 0 && <p className="sf-small">Aucune fiche non vérifiée parmi les 100 dernières.</p>}
        {aVerifier && aVerifier.length > 0 && (
          <ul className="divide-y divide-bordure rounded-btn border-2 border-bordure">
            {aVerifier.map((f) => {
              const v = verification[f.id];
              return (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-s2 p-s2">
                  <span className="sf-small">
                    <Link href={`/sessions/${f.id}`}>{f.spot_nom ?? f.spot_id}</Link> · {dateCourte(f.date)} · {duree(f.duree_min)} · envoyée par {f.source}
                  </span>
                  {v === "ok" ? (
                    <span role="status" className="sf-small font-bold">Vérifiée</span>
                  ) : (
                    <span className="flex flex-col items-end gap-1">
                      <button type="button" onClick={() => marquerVerifiee(f.id)} disabled={v === "envoi"} className="sf-btn sf-btn--ghost">
                        {v === "envoi" ? "Envoi…" : "Marquer vérifiée"}
                      </button>
                      {v && v !== "envoi" && <span role="alert" className="sf-micro font-bold text-erreur">{v}</span>}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="g-mois" className="space-y-s2">
        <h2 id="g-mois" className="sf-h3">Heures dans l&apos;eau par mois</h2>
        {mois.length ? <BarresVerticales titre="Heures dans l'eau par mois" unite="heures" donnees={mois.map((m) => ({ etiquette: moisCourt(m.mois), valeur: m.heures }))} />
          : <p className="sf-small">Pas de session sur la période.</p>}
        {spot && <p className="sf-micro text-texte-doux">Le détail par mois couvre tous les spots.</p>}
      </section>

      <section aria-labelledby="g-pollution" className="space-y-s2">
        <h2 id="g-pollution" className="sf-h3">Pollution signalée par spot</h2>
        <PollutionParSpot lignes={parSpot.filter((s) => s.dechets + s.eau_trouble + s.odeur + s.mousse_ou_irisation > 0).map((s) => ({ ...s, nom: s.nom }))} />
      </section>

      <section aria-labelledby="g-export" className="space-y-s3 rounded-btn bg-navy p-s4 text-white">
        <h2 id="g-export" className="sf-h3">Pour Surfrider</h2>
        <label className="flex items-center gap-s2 sf-small">
          <input type="checkbox" className="size-5" checked={inclureNonVerifiees} onChange={(e) => setInclureNonVerifiees(e.target.checked)} />
          Inclure les fiches non vérifiées (envoyées depuis un terminal)
        </label>
        <div className="flex flex-wrap gap-s3">
          <button type="button" onClick={exporter} className="sf-btn sf-btn--white">Exporter en CSV</button>
          <button type="button" onClick={genererRapport} disabled={occupe} className="sf-btn sf-btn--white">
            {occupe ? "Rédaction du rapport…" : "Générer le rapport"}
          </button>
        </div>
        <p className="sf-micro text-white/80">L&apos;export contient les symptômes déclarés avec consentement : à ne transmettre qu&apos;à Surfrider.</p>
      </section>

      {message && <p role="alert" className="sf-small font-bold">{message}</p>}
      {rapport && (
        <section aria-labelledby="rapport" className="space-y-s2">
          <h2 id="rapport" className="sf-h3">Rapport</h2>
          {rapport.id ? (
            <p className="flex flex-wrap gap-s3">
              <a href={urlExportRapport(rapport.id, "md")} download className="sf-btn sf-btn--ghost">Télécharger .md</a>
              <a href={urlExportRapport(rapport.id, "json")} download className="sf-btn sf-btn--ghost">Télécharger .json</a>
            </p>
          ) : (
            <p className="sf-micro text-texte-doux">Export indisponible : le serveur n&apos;a pas renvoyé l&apos;identifiant du rapport.</p>
          )}
          <pre className="max-h-[480px] overflow-auto whitespace-pre-wrap rounded-btn bg-mist p-s3 sf-small">{rapport.texte}</pre>
        </section>
      )}
      <button type="button" className="sf-small underline" onClick={() => { sessionStorage.removeItem(CLE); setJeton(null); }}>Fermer la session admin</button>
    </div>
  );
}
