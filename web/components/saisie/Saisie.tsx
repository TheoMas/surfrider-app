"use client";
// Saisie d'une session, en quatre temps :
//   1. récit libre (« 2 h ce matin aux Cavaliers, eau trouble… ») → brouillon par l'IA de DocAgent,
//      ou dans le téléphone sans réseau (mêmes heuristiques que le serveur) ;
//   2. questions de relance pour ce qui manque ;
//   3. fiche modifiable, en puces pour aller vite ;
//   4. aperçu et confirmation, puis envoi (ou mise en file si le réseau manque).
// Les symptômes ne partent JAMAIS avec la fiche : ce sont des données de santé, déclarées à part,
// avec un consentement explicite, sur la page de la fiche.
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { api, ErreurApi } from "@/lib/api/navigateur";
import type { Brouillon, NouvelleSession, Spot } from "@/lib/api/types";
import { identifiantAppareil } from "@/lib/appareil";
import { envoyerOuMettreEnFile } from "@/lib/file-envoi";
import { ficheHorsLigne } from "@/lib/hors-ligne";
import { chargerSpots, trouverSpot } from "@/lib/spots-locaux";
import { aujourdhui, dateLongue, DISCIPLINES, duree, libelle, POLLUTIONS, PRODUITS } from "@/lib/format";
import { versSession } from "@/lib/commun";

type Etape = "recit" | "fiche" | "apercu" | "envoyee";
type Formulaire = Required<Pick<NouvelleSession, "spot_id" | "date">> & Omit<NouvelleSession, "spot_id" | "date" | "source" | "client_uuid" | "appareil_id">;

const VIDE: Formulaire = {
  spot_id: "", date: aujourdhui(), heure_debut: null, heure_fin: null, duree_min: null, discipline: null, pseudo: null,
  frequentation: {}, produits: [], pollution: {}, commentaire: null,
};

const EXEMPLE = "Session de 2 h ce matin aux Cavaliers à Anglet, eau trouble et pas mal de sacs plastique. Crème solaire. Une vingtaine de surfeurs, 2 bateaux de pêche.";

/** Garde les valeurs renseignées (ni null, ni undefined) d'un objet. */
const renseigne = <T extends object>(o: T | undefined): Partial<T> =>
  Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== null && v !== undefined)) as Partial<T>;

/**
 * Brouillon (récit) → champs du formulaire, avec le spot connu le plus probable. versSession (module partagé
 * avec DocAgent) borne tout comme le schéma de l'API : textes tronqués, entiers arrondis, durée 1..600.
 * Sans ces bornes, un brouillon hors limites partait en 400, et restait « Refusée » dans la file hors ligne.
 */
function versFormulaire(b: Brouillon, spots: Spot[], actuel: Formulaire): Formulaire {
  const f = b.fiche;
  const corps = versSession(f); // spot retrouvé à part (liste gardée dans le téléphone)
  const spot = trouverSpot(spots, f.spot, f.ville);
  return {
    ...actuel,
    spot_id: spot?.id ?? actuel.spot_id,
    date: corps.date ?? actuel.date,
    heure_debut: corps.heure_debut ?? actuel.heure_debut,
    heure_fin: corps.heure_fin ?? actuel.heure_fin,
    duree_min: corps.duree_min ?? actuel.duree_min,
    discipline: corps.discipline ?? actuel.discipline,
    frequentation: { ...actuel.frequentation, ...renseigne(corps.frequentation) },
    produits: corps.produits?.length ? corps.produits : actuel.produits,
    pollution: { ...actuel.pollution, ...renseigne(corps.pollution) },
    commentaire: actuel.commentaire ?? corps.commentaire ?? null,
  };
}

export function Saisie({ spotInitial }: { spotInitial?: string }) {
  const [etape, setEtape] = useState<Etape>("recit");
  const [spots, setSpots] = useState<Spot[]>([]);
  const [recit, setRecit] = useState("");
  const [reponse, setReponse] = useState("");
  const [brouillon, setBrouillon] = useState<Brouillon | null>(null);
  const [form, setForm] = useState<Formulaire>({ ...VIDE, spot_id: spotInitial ?? "" });
  const [occupe, setOccupe] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [resultat, setResultat] = useState<{ id?: string; enFile: boolean } | null>(null);
  // Un identifiant par fiche, pas par clic : un double envoi (clic répété, réseau qui revient) ne crée
  // jamais de doublon côté DocAgent. Il n'est renouvelé qu'après un envoi réussi ou une mise en file.
  const clientUuid = useRef<string | null>(null);

  // Spots du serveur, ou ceux gardés dans le téléphone si le réseau manque.
  useEffect(() => {
    chargerSpots().then(setSpots);
  }, []);

  /** Récit → brouillon. L'IA de DocAgent si elle répond, sinon le téléphone (heuristiques, sans réseau). */
  async function preparer(texte: string, precedente?: Brouillon["fiche"]) {
    setOccupe(true);
    setMessage(null);
    let b: Brouillon;
    try {
      if (!navigator.onLine) throw new ErreurApi("hors ligne", 0);
      b = await api.remplirFiche(texte, { aujourdhui: aujourdhui(), fichePrecedente: precedente });
    } catch (e) {
      b = ficheHorsLigne(texte, precedente);
      // Limite atteinte (429) : on le dit. Panne du serveur ou du réseau : la ligne d'état suffit.
      if (e instanceof ErreurApi && (e.status === 429 || e.status === 503)) setMessage(`${e.message} Fiche préparée dans le téléphone, sans IA.`);
      else if (e instanceof ErreurApi && e.status === 0 && navigator.onLine) setMessage("Le serveur met trop de temps à répondre : fiche préparée dans le téléphone, sans IA.");
    }
    setBrouillon(b);
    setForm((f) => versFormulaire(b, spots, f));
    setOccupe(false);
    setEtape("fiche");
  }

  const spot = spots.find((s) => s.id === form.spot_id);
  const manquants = (brouillon?.manquants ?? []).filter((m) => !(m.champ === "spot" && form.spot_id) && !(m.champ === "ville" && form.spot_id));
  const erreurs = useMemo(() => {
    const e: Record<string, string> = {};
    if (!form.spot_id) e.spot_id = "Choisissez le spot.";
    if (!form.date) e.date = "Indiquez le jour de la session.";
    else if (form.date > aujourdhui()) e.date = "La date est dans le futur.";
    if (form.heure_debut && form.heure_fin && form.heure_fin <= form.heure_debut) e.heure_fin = "L'heure de fin doit être après le début.";
    if (form.duree_min != null && (form.duree_min < 1 || form.duree_min > 600)) e.duree_min = "Entre 1 et 600 minutes.";
    return e;
  }, [form]);

  async function envoyer() {
    setOccupe(true);
    setMessage(null);
    const fiche: NouvelleSession & { client_uuid: string } = {
      ...form,
      pseudo: form.pseudo?.trim() || null,
      commentaire: form.commentaire?.trim() || null,
      client_uuid: (clientUuid.current ??= crypto.randomUUID()),
      appareil_id: identifiantAppareil(),
      source: window.matchMedia("(display-mode: standalone)").matches ? "pwa" : "web",
    };
    try {
      const r = await envoyerOuMettreEnFile(fiche);
      setResultat({ id: r.session?.id, enFile: r.enFile });
      clientUuid.current = null; // fiche partie (ou en file) : la prochaine aura son propre identifiant
      setEtape("envoyee");
    } catch (e) {
      const err = e as ErreurApi;
      setMessage([err.message, ...(err.details ?? [])].join(" · "));
    } finally {
      setOccupe(false);
    }
  }

  const maj = <K extends keyof Formulaire>(k: K, v: Formulaire[K]) => setForm((f) => ({ ...f, [k]: v }));
  const nombre = (v: string) => (v === "" ? null : Math.max(0, Math.round(Number(v))));

  // ───────────────────────── 1. Récit ─────────────────────────
  if (etape === "recit")
    return (
      <form className="space-y-s3" onSubmit={(e) => { e.preventDefault(); if (recit.trim()) preparer(recit); }}>
        <label htmlFor="recit" className="sf-h3 block">Racontez votre session</label>
        <p className="sf-small text-texte-doux" id="aide-recit">
          Où, quand, combien de temps, l&apos;eau, les déchets, le monde à l&apos;eau, les produits utilisés… En une ou deux phrases.
        </p>
        <textarea
          id="recit" aria-describedby="aide-recit" rows={5} maxLength={5000} value={recit} onChange={(e) => setRecit(e.target.value)}
          placeholder={EXEMPLE} className="w-full rounded-btn border-2 border-bordure bg-surface p-s3 focus:border-blue"
        />
        <div className="flex flex-wrap items-center gap-s3">
          <button type="submit" disabled={occupe || !recit.trim()} className="sf-btn sf-btn--a11y">
            {occupe ? "Préparation de la fiche…" : "Préparer la fiche"}
          </button>
          <button type="button" className="sf-small underline" onClick={() => setRecit(EXEMPLE)}>Voir un exemple</button>
          <button type="button" className="sf-small underline" onClick={() => setEtape("fiche")}>Remplir le formulaire directement</button>
        </div>
      </form>
    );

  // ───────────────────────── 4. Envoyée ─────────────────────────
  if (etape === "envoyee")
    return (
      <div className="space-y-s3" role="status">
        <h2 className="sf-h2">{resultat?.enFile ? "Fiche gardée sur le téléphone" : "Merci, fiche envoyée"}</h2>
        <p className="sf-texte">
          {resultat?.enFile
            ? "Pas de connexion au serveur pour l'instant : la fiche partira toute seule dès qu'il sera joignable."
            : "Elle rejoint les données que Surfrider suit toute l'année sur ce spot."}
        </p>
        {brouillon?.fiche.symptomes?.length ? (
          <p className="sf-texte rounded-btn bg-mist p-s3">
            Vous avez parlé de symptômes après la session. Ce sont des données de santé : elles ne sont pas dans la fiche.
            Vous pouvez les déclarer à part, avec votre accord, depuis la page de la fiche.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-s3">
          {resultat?.id && <Link href={`/sessions/${resultat.id}`} className="sf-btn sf-btn--a11y">Voir la fiche</Link>}
          <Link href="/sessions" className="sf-btn sf-btn--ghost">Mes sessions</Link>
        </div>
      </div>
    );

  // ───────────────────────── 3. Aperçu avant envoi ─────────────────────────
  if (etape === "apercu")
    return (
      <div className="space-y-s4">
        <h2 className="sf-h3">Vérifiez avant d&apos;envoyer</h2>
        <dl className="grid gap-s2 rounded-btn bg-mist p-s3 sm:grid-cols-2">
          <Ligne nom="Spot" valeur={spot ? `${spot.nom} · ${spot.ville}` : "—"} />
          <Ligne nom="Date" valeur={dateLongue(form.date)} />
          <Ligne nom="Horaires" valeur={[form.heure_debut, form.heure_fin].filter(Boolean).join(" à ") || "—"} />
          <Ligne nom="Durée" valeur={duree(form.duree_min)} />
          <Ligne nom="Discipline" valeur={libelle(DISCIPLINES, form.discipline)} />
          <Ligne nom="À l'eau" valeur={[form.frequentation?.pratiquants != null && `${form.frequentation.pratiquants} pratiquants`, form.frequentation?.baigneurs != null && `${form.frequentation.baigneurs} baigneurs`].filter(Boolean).join(", ") || "—"} />
          <Ligne nom="Pollution" valeur={POLLUTIONS.filter((p) => form.pollution?.[p.cle as keyof typeof form.pollution] === true).map((p) => p.libelle).concat(form.pollution?.autre ? [form.pollution.autre] : []).join(", ") || "rien signalé"} />
          <Ligne nom="Produits" valeur={form.produits?.map((p) => PRODUITS[p]).join(", ") || "—"} />
        </dl>
        <p className="sf-small text-texte-doux">
          La fiche sera visible publiquement, sans identifiant ni donnée de santé. Le pseudo est facultatif.
        </p>
        {message && <p role="alert" className="sf-small font-bold text-erreur">{message}</p>}
        <div className="flex flex-wrap gap-s3">
          <button type="button" onClick={envoyer} disabled={occupe} className="sf-btn sf-btn--a11y">
            {occupe ? "Envoi…" : "Confirmer l'envoi"}
          </button>
          <button type="button" onClick={() => setEtape("fiche")} className="sf-btn sf-btn--ghost">Modifier</button>
        </div>
      </div>
    );

  // ───────────────────────── 2. Relances + fiche modifiable ─────────────────────────
  return (
    <form className="space-y-s5" noValidate onSubmit={(e) => { e.preventDefault(); if (!Object.keys(erreurs).length) setEtape("apercu"); }}>
      {brouillon && (
        <p className="sf-micro text-texte-doux">
          {brouillon.run?.mode === "ia"
            ? "Fiche préparée par l'IA de l'équipe."
            : brouillon.run?.reason?.startsWith("hors ligne")
              ? "Fiche préparée dans le téléphone, sans IA ni réseau."
              : "Fiche préparée sans IA (modèles momentanément indisponibles)."}{" "}
          Vérifiez et complétez.
        </p>
      )}
      {message && <p role="status" className="sf-small font-bold">{message}</p>}
      {brouillon?.anomalies?.map((a) => (
        <p key={a.champ + a.message} role="alert" className="rounded-btn bg-mist p-s2 sf-small"><strong>À vérifier :</strong> {a.message}</p>
      ))}

      {manquants.length > 0 && (
        <section aria-labelledby="relances" className="space-y-s2 rounded-btn border-2 border-sky p-s3">
          <h2 id="relances" className="sf-h3">Il manque quelques infos</h2>
          <ul className="list-disc space-y-1 pl-5 sf-small">{manquants.map((m) => <li key={m.champ}>{m.question}</li>)}</ul>
          <label htmlFor="reponse" className="sr-only">Votre réponse</label>
          <div className="flex flex-col gap-s2 sm:flex-row">
            <input id="reponse" value={reponse} onChange={(e) => setReponse(e.target.value)} placeholder="Répondez en une phrase"
              className="min-h-11 flex-1 rounded-btn border-2 border-bordure px-s2" />
            <button type="button" disabled={!reponse.trim() || occupe} className="sf-btn sf-btn--ghost"
              onClick={() => { preparer(reponse, brouillon?.fiche); setReponse(""); }}>
              {occupe ? "…" : "Compléter"}
            </button>
          </div>
        </section>
      )}

      <fieldset className="grid gap-s3 sm:grid-cols-2">
        <legend className="sf-h3 mb-s2">La session</legend>
        <Champ id="spot" label="Spot" erreur={erreurs.spot_id} className="sm:col-span-2">
          <select id="spot" value={form.spot_id} onChange={(e) => maj("spot_id", e.target.value)} className={CHAMP} aria-invalid={!!erreurs.spot_id}>
            <option value="">Choisir un spot…</option>
            {spots.map((s) => <option key={s.id} value={s.id}>{s.nom} · {s.ville}</option>)}
          </select>
        </Champ>
        <Champ id="date" label="Date" erreur={erreurs.date}>
          <input id="date" type="date" max={aujourdhui()} value={form.date} onChange={(e) => maj("date", e.target.value)} className={CHAMP} aria-invalid={!!erreurs.date} />
        </Champ>
        <Champ id="discipline" label="Discipline">
          <select id="discipline" value={form.discipline ?? ""} onChange={(e) => maj("discipline", e.target.value || null)} className={CHAMP}>
            <option value="">—</option>
            {DISCIPLINES.map((d) => <option key={d.cle} value={d.cle}>{d.libelle}</option>)}
          </select>
        </Champ>
        <Champ id="debut" label="Entrée dans l'eau">
          <input id="debut" type="time" value={form.heure_debut ?? ""} onChange={(e) => maj("heure_debut", e.target.value || null)} className={CHAMP} />
        </Champ>
        <Champ id="fin" label="Sortie de l'eau" erreur={erreurs.heure_fin}>
          <input id="fin" type="time" value={form.heure_fin ?? ""} onChange={(e) => maj("heure_fin", e.target.value || null)} className={CHAMP} aria-invalid={!!erreurs.heure_fin} />
        </Champ>
        <Champ id="duree" label="Durée (minutes)" erreur={erreurs.duree_min}>
          <input id="duree" type="number" inputMode="numeric" min={1} max={600} value={form.duree_min ?? ""} onChange={(e) => maj("duree_min", nombre(e.target.value))} className={CHAMP} aria-invalid={!!erreurs.duree_min} />
        </Champ>
        <Champ id="pseudo" label="Pseudo (facultatif)">
          <input id="pseudo" maxLength={40} value={form.pseudo ?? ""} onChange={(e) => maj("pseudo", e.target.value)} className={CHAMP} autoComplete="nickname" />
        </Champ>
      </fieldset>

      <fieldset className="space-y-s2">
        <legend className="sf-h3 mb-s2">L&apos;eau</legend>
        <Puces
          options={Object.fromEntries(POLLUTIONS.map((p) => [p.cle, p.libelle]))}
          actives={POLLUTIONS.map((p) => p.cle).filter((k) => form.pollution?.[k as keyof typeof form.pollution] === true)}
          onBasculer={(k, on) => maj("pollution", { ...form.pollution, [k]: on })}
        />
        <label htmlFor="dechets-desc" className="sf-small block">Déchets vus (facultatif)</label>
        <input id="dechets-desc" maxLength={200} value={form.pollution?.dechets_description ?? ""} placeholder="sacs plastique, bouteilles, filets…"
          onChange={(e) => maj("pollution", { ...form.pollution, dechets_description: e.target.value || null })} className={CHAMP} />
        <label htmlFor="pollution-autre" className="sf-small block">Autre pollution observée (facultatif)</label>
        <input id="pollution-autre" maxLength={200} value={form.pollution?.autre ?? ""} placeholder="algues en masse, nappe irisée…"
          onChange={(e) => maj("pollution", { ...form.pollution, autre: e.target.value || null })} className={CHAMP} />
      </fieldset>

      <fieldset className="grid grid-cols-2 gap-s3 sm:grid-cols-5">
        <legend className="sf-h3 mb-s2">Le monde à l&apos;eau</legend>
        {([["pratiquants", "Pratiquants"], ["baigneurs", "Baigneurs"], ["bateaux_peche", "Bateaux de pêche"], ["bateaux_loisir", "Bateaux de loisir"], ["bateaux_voile", "Voiliers"]] as const).map(([k, l]) => (
          <Champ key={k} id={k} label={l}>
            <input id={k} type="number" inputMode="numeric" min={0} value={form.frequentation?.[k] ?? ""}
              onChange={(e) => maj("frequentation", { ...form.frequentation, [k]: nombre(e.target.value) })} className={CHAMP} />
          </Champ>
        ))}
      </fieldset>

      <fieldset className="space-y-s2">
        <legend className="sf-h3 mb-s2">Produits utilisés aujourd&apos;hui</legend>
        <Puces
          options={PRODUITS}
          actives={form.produits ?? []}
          onBasculer={(k, on) =>
            maj("produits", on ? (k === "aucun" ? ["aucun"] : [...(form.produits ?? []).filter((p) => p !== "aucun"), k]) : (form.produits ?? []).filter((p) => p !== k))
          }
        />
      </fieldset>

      <Champ id="commentaire" label="Un mot de plus (facultatif)">
        <textarea id="commentaire" rows={3} maxLength={1000} value={form.commentaire ?? ""} onChange={(e) => maj("commentaire", e.target.value)} className={CHAMP} />
      </Champ>

      <div className="flex flex-wrap gap-s3">
        <button type="submit" className="sf-btn sf-btn--a11y">Voir l&apos;aperçu</button>
        <button type="button" onClick={() => setEtape("recit")} className="sf-btn sf-btn--ghost">Revenir au récit</button>
      </div>
      {Object.keys(erreurs).length > 0 && <p className="sf-small text-texte-doux">Champs obligatoires : spot et date.</p>}
    </form>
  );
}

const CHAMP = "min-h-11 w-full rounded-btn border-2 border-bordure bg-surface px-s2 py-1 focus:border-blue aria-[invalid=true]:border-erreur";

function Champ({ id, label, erreur, className = "", children }: { id: string; label: string; erreur?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="sf-caption mb-1 block">{label}</label>
      {children}
      {erreur && <p id={`${id}-erreur`} className="mt-1 sf-micro font-bold text-erreur">{erreur}</p>}
    </div>
  );
}

function Puces({ options, actives, onBasculer }: { options: Record<string, string>; actives: string[]; onBasculer: (k: string, on: boolean) => void }) {
  return (
    <div className="flex flex-wrap gap-s2" role="group">
      {Object.entries(options).map(([k, l]) => {
        const on = actives.includes(k);
        return (
          <button key={k} type="button" aria-pressed={on} onClick={() => onBasculer(k, !on)}
            className={`sf-pill min-h-11 border-2 px-s3 sf-small font-bold transition-colors ${on ? "border-blue bg-blue text-white" : "border-bordure bg-surface text-texte hover:border-blue"}`}>
            {l}
          </button>
        );
      })}
    </div>
  );
}

function Ligne({ nom, valeur }: { nom: string; valeur: string }) {
  return (
    <div>
      <dt className="sf-caption uppercase text-texte-doux">{nom}</dt>
      <dd>{valeur}</dd>
    </div>
  );
}
