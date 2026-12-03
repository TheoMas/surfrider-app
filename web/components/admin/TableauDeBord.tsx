"use client";
// Tableau de bord Surfrider, derrière le jeton admin de DocAgent (gardé dans l'onglet seulement,
// sessionStorage). Les agrégats sont publics, mais l'export (symptômes inclus) exige le jeton.
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { api, ErreurApi } from "@/lib/api/navigateur";
import type { Stats } from "@/lib/api/types";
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
  const [rapport, setRapport] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);

  useEffect(() => {
    if (jeton) api.stats().then(setStats).catch((e) => setMessage((e as Error).message));
  }, [jeton]);

  /** Vérifie le jeton en demandant l'export (seule route admin en lecture). */
  async function connexion(e: React.FormEvent) {
    e.preventDefault();
    setErreurJeton(null);
    try {
      await api.exportCsv(saisie.trim());
      sessionStorage.setItem(CLE, saisie.trim());
      setJeton(saisie.trim());
    } catch (err) {
      setErreurJeton(err instanceof ErreurApi ? err.message : "Vérification impossible.");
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
    setOccupe(true);
    setMessage(null);
    try {
      const r = await fetch(`${process.env.NEXT_PUBLIC_API_BASE ?? ""}/api/ia/rapport`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-DocAgent-Admin": jeton ?? "" },
        body: JSON.stringify({ depuis: depuis || undefined, spots: spot ? [spot] : undefined, format: "md" }),
      });
      if (r.status === 404) throw new Error("Le rapport n'est pas encore disponible sur le serveur (piste IA en cours).");
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `Erreur ${r.status}`);
      setRapport(await r.text());
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setOccupe(false);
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
        <p className="sf-micro text-navy/70">Réservé à l&apos;équipe et à Surfrider. Le jeton reste dans cet onglet.</p>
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
        {[["Sessions", String(sessions)], ["Heures dans l'eau", String(heures)], ["Non vérifiées", String(stats.non_verifiees)]].map(([n, v]) => (
          <div key={n} className="rounded-btn bg-mist p-s3">
            <dt className="sf-caption uppercase">{n}</dt>
            <dd className="sf-h2">{v}</dd>
          </div>
        ))}
      </dl>

      <section aria-labelledby="g-mois" className="space-y-s2">
        <h2 id="g-mois" className="sf-h3">Heures dans l&apos;eau par mois</h2>
        {mois.length ? <BarresVerticales titre="Heures dans l'eau par mois" unite="heures" donnees={mois.map((m) => ({ etiquette: moisCourt(m.mois), valeur: m.heures }))} />
          : <p className="sf-small">Pas de session sur la période.</p>}
        {spot && <p className="sf-micro text-navy/70">Le détail par mois couvre tous les spots.</p>}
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
          <pre className="max-h-[480px] overflow-auto whitespace-pre-wrap rounded-btn bg-mist p-s3 sf-small">{rapport}</pre>
        </section>
      )}
      <button type="button" className="sf-small underline" onClick={() => { sessionStorage.removeItem(CLE); setJeton(null); }}>Fermer la session admin</button>
    </div>
  );
}
