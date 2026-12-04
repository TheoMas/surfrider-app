"use client";
// Saisie d'une session, en quatre temps :
//   1. récit libre (« 2 h ce matin aux Cavaliers, eau trouble… ») → brouillon par l'IA de l'API,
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
import { aujourdhui, dateLongue, DISCIPLINES, duree, POLLUTIONS, PRODUITS } from "@/lib/format";
import { versSession } from "@/lib/commun";
import { T } from "@/components/i18n/T";
import { LireAVoixHaute } from "@/components/voix/LireAVoixHaute";
import { dateLongueEn, libelleL, type Cle } from "@/lib/i18n";
import { useLangue, useT } from "@/lib/i18n/client";

const CLE_FICHE_ASSISTANT = "sf-fiche-assistant"; // même clé que components/bulle/PanneauAssistant

type Etape = "recit" | "fiche" | "apercu" | "envoyee";
type Formulaire = Required<Pick<NouvelleSession, "spot_id" | "date">> & Omit<NouvelleSession, "spot_id" | "date" | "source" | "client_uuid" | "appareil_id">;

const VIDE: Formulaire = {
  spot_id: "", date: aujourdhui(), heure_debut: null, heure_fin: null, duree_min: null, discipline: null, pseudo: null,
  frequentation: {}, produits: [], pollution: {}, commentaire: null,
};


/** Garde les valeurs renseignées (ni null, ni undefined) d'un objet. */
const renseigne = <T extends object>(o: T | undefined): Partial<T> =>
  Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== null && v !== undefined)) as Partial<T>;

/**
 * Brouillon (récit) → champs du formulaire, avec le spot connu le plus probable. versSession (module partagé
 * avec l'API) borne tout comme le schéma de l'API : textes tronqués, entiers arrondis, durée 1..600.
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
  // jamais de doublon côté API. Il n'est renouvelé qu'après un envoi réussi ou une mise en file.
  const clientUuid = useRef<string | null>(null);
  const t = useT();
  const langue = useLangue();
  const EXEMPLE = t("saisie.exemple");

  // Spots du serveur, ou ceux gardés dans le téléphone si le réseau manque.
  // Fiche préparée par l'assistant du site (« Modifier dans le formulaire ») : reprise une fois, puis oubliée.
  useEffect(() => {
    chargerSpots().then((s) => {
      setSpots(s);
      let reprise: Partial<Formulaire> | null = null;
      try {
        reprise = JSON.parse(sessionStorage.getItem(CLE_FICHE_ASSISTANT) ?? "null");
        sessionStorage.removeItem(CLE_FICHE_ASSISTANT);
      } catch { /* navigation privée ou contenu illisible */ }
      if (reprise?.spot_id) {
        setForm({ ...VIDE, ...reprise, frequentation: reprise.frequentation ?? {}, produits: reprise.produits ?? [], pollution: reprise.pollution ?? {} });
        setEtape("fiche");
      }
    });
  }, []);

  /** Récit → brouillon. L'IA de l'API si elle répond, sinon le téléphone (heuristiques, sans réseau). */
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
      if (e instanceof ErreurApi && (e.status === 429 || e.status === 503)) setMessage(t("saisie.limite", { m: e.message }));
      else if (e instanceof ErreurApi && e.status === 0 && navigator.onLine) setMessage(t("saisie.lent"));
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
    if (!form.spot_id) e.spot_id = t("saisie.errSpot");
    if (!form.date) e.date = t("saisie.errDate");
    else if (form.date > aujourdhui()) e.date = t("saisie.errFutur");
    if (form.heure_debut && form.heure_fin && form.heure_fin <= form.heure_debut) e.heure_fin = t("saisie.errFin");
    if (form.duree_min != null && (form.duree_min < 1 || form.duree_min > 600)) e.duree_min = t("saisie.errDuree");
    return e;
  }, [form, t]);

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
        <label htmlFor="recit" className="sf-h3 block"><T k="saisie.recitLabel" /></label>
        <p className="sf-small text-texte-doux" id="aide-recit"><T k="saisie.recitAide" /></p>
        <textarea
          id="recit" aria-describedby="aide-recit" rows={5} maxLength={5000} value={recit} onChange={(e) => setRecit(e.target.value)}
          placeholder={EXEMPLE} className="w-full rounded-btn border-2 border-bordure bg-surface p-s3 focus:border-blue"
        />
        <div className="flex flex-wrap items-center gap-s3">
          <button type="submit" disabled={occupe || !recit.trim()} className="sf-btn sf-btn--a11y">
            <T k={occupe ? "saisie.preparation" : "saisie.preparer"} />
          </button>
          <button type="button" className="sf-small underline" onClick={() => setRecit(EXEMPLE)}><T k="saisie.voirExemple" /></button>
          <button type="button" className="sf-small underline" onClick={() => setEtape("fiche")}><T k="saisie.direct" /></button>
        </div>
      </form>
    );

  // ───────────────────────── 4. Envoyée ─────────────────────────
  if (etape === "envoyee")
    return (
      <div className="space-y-s3" role="status">
        <h2 className="sf-h2"><T k={resultat?.enFile ? "saisie.gardee" : "saisie.merci"} /></h2>
        <p className="sf-texte">
          <T k={resultat?.enFile ? "saisie.gardeeTexte" : "saisie.merciTexte"} />
        </p>
        {brouillon?.fiche.symptomes?.length ? (
          <p className="sf-texte rounded-btn bg-mist p-s3"><T k="saisie.symptomes" /></p>
        ) : null}
        <div className="flex flex-wrap gap-s3">
          {resultat?.id && <Link href={`/sessions/${resultat.id}`} className="sf-btn sf-btn--a11y"><T k="saisie.voirFiche" /></Link>}
          <Link href="/sessions" className="sf-btn sf-btn--ghost"><T k="saisie.mesSessions" /></Link>
        </div>
      </div>
    );

  // ───────────────────────── 3. Aperçu avant envoi ─────────────────────────
  if (etape === "apercu")
    return (
      <div className="space-y-s4">
        <h2 className="sf-h3"><T k="saisie.verifierAvant" /></h2>
        <dl className="grid gap-s2 rounded-btn bg-mist p-s3 sm:grid-cols-2">
          <Ligne nom="saisie.spot" valeur={spot ? `${spot.nom} · ${spot.ville}` : "—"} />
          <Ligne nom="saisie.date" valeur={langue === "en" ? dateLongueEn(form.date) : dateLongue(form.date)} />
          <Ligne nom="saisie.horaires" valeur={[form.heure_debut, form.heure_fin].filter(Boolean).join(` ${t("saisie.a")} `) || "—"} />
          <Ligne nom="saisie.dureeCourt" valeur={duree(form.duree_min)} />
          <Ligne nom="saisie.discipline" valeur={libelleL(langue, "discipline", form.discipline)} />
          <Ligne nom="saisie.aLeau" valeur={[form.frequentation?.pratiquants != null && t("saisie.nPratiquants", { n: form.frequentation.pratiquants }), form.frequentation?.baigneurs != null && t("saisie.nBaigneurs", { n: form.frequentation.baigneurs })].filter(Boolean).join(", ") || "—"} />
          <Ligne nom="saisie.pollution" valeur={POLLUTIONS.filter((p) => form.pollution?.[p.cle as keyof typeof form.pollution] === true).map((p) => libelleL(langue, "pollution", p.cle)).concat(form.pollution?.autre ? [form.pollution.autre] : []).join(", ") || t("saisie.rienSignale")} />
          <Ligne nom="saisie.produits" valeur={form.produits?.map((p) => libelleL(langue, "produit", p)).join(", ") || "—"} />
        </dl>
        <p className="sf-small text-texte-doux"><T k="saisie.public" /></p>
        {message && <p role="alert" className="sf-small font-bold text-erreur">{message}</p>}
        <div className="flex flex-wrap gap-s3">
          <button type="button" onClick={envoyer} disabled={occupe} className="sf-btn sf-btn--a11y">
            <T k={occupe ? "saisie.envoi" : "saisie.confirmer"} />
          </button>
          <button type="button" onClick={() => setEtape("fiche")} className="sf-btn sf-btn--ghost"><T k="saisie.modifier" /></button>
        </div>
      </div>
    );

  // ───────────────────────── 2. Relances + fiche modifiable ─────────────────────────
  return (
    <form className="space-y-s5" noValidate onSubmit={(e) => { e.preventDefault(); if (!Object.keys(erreurs).length) setEtape("apercu"); }}>
      {brouillon && (
        <p className="sf-micro text-texte-doux">
          <T k={brouillon.run?.mode === "ia" ? "saisie.parIa" : brouillon.run?.reason?.startsWith("hors ligne") ? "saisie.parTelephone" : "saisie.sansIa"} />{" "}
          <T k="saisie.verifiez" />
        </p>
      )}
      {message && <p role="status" className="sf-small font-bold">{message}</p>}
      {brouillon?.anomalies?.map((a) => (
        <p key={a.champ + a.message} role="alert" className="rounded-btn bg-mist p-s2 sf-small"><strong><T k="saisie.aVerifier" /></strong> {a.message}</p>
      ))}

      {manquants.length > 0 && (
        <section aria-labelledby="relances" className="space-y-s2 rounded-btn border-2 border-sky p-s3">
          <div className="flex flex-wrap items-center justify-between gap-s2">
            <h2 id="relances" className="sf-h3"><T k="saisie.manque" /></h2>
            <LireAVoixHaute textes={manquants.map((m) => m.question)} />
          </div>
          <ul className="list-disc space-y-1 pl-5 sf-small">{manquants.map((m) => <li key={m.champ}>{m.question}</li>)}</ul>
          <label htmlFor="reponse" className="sr-only"><T k="saisie.reponse" /></label>
          <div className="flex flex-col gap-s2 sm:flex-row">
            <input id="reponse" value={reponse} onChange={(e) => setReponse(e.target.value)} placeholder={t("saisie.reponsePlaceholder")}
              className="min-h-11 flex-1 rounded-btn border-2 border-bordure px-s2" />
            <button type="button" disabled={!reponse.trim() || occupe} className="sf-btn sf-btn--ghost"
              onClick={() => { preparer(reponse, brouillon?.fiche); setReponse(""); }}>
              {occupe ? "…" : <T k="saisie.completer" />}
            </button>
          </div>
        </section>
      )}

      <fieldset className="grid gap-s3 sm:grid-cols-2">
        <legend className="sf-h3 mb-s2"><T k="saisie.laSession" /></legend>
        <Champ id="spot" label="saisie.spot" erreur={erreurs.spot_id} className="sm:col-span-2">
          <select id="spot" value={form.spot_id} onChange={(e) => maj("spot_id", e.target.value)} className={CHAMP} aria-invalid={!!erreurs.spot_id}>
            <option value="">{t("saisie.choisirSpot")}</option>
            {spots.map((s) => <option key={s.id} value={s.id}>{s.nom} · {s.ville}</option>)}
          </select>
        </Champ>
        <Champ id="date" label="saisie.date" erreur={erreurs.date}>
          <input id="date" type="date" max={aujourdhui()} value={form.date} onChange={(e) => maj("date", e.target.value)} className={CHAMP} aria-invalid={!!erreurs.date} />
        </Champ>
        <Champ id="discipline" label="saisie.discipline">
          <select id="discipline" value={form.discipline ?? ""} onChange={(e) => maj("discipline", e.target.value || null)} className={CHAMP}>
            <option value="">—</option>
            {DISCIPLINES.map((d) => <option key={d.cle} value={d.cle}>{libelleL(langue, "discipline", d.cle)}</option>)}
          </select>
        </Champ>
        <Champ id="debut" label="saisie.debut">
          <input id="debut" type="time" value={form.heure_debut ?? ""} onChange={(e) => maj("heure_debut", e.target.value || null)} className={CHAMP} />
        </Champ>
        <Champ id="fin" label="saisie.fin" erreur={erreurs.heure_fin}>
          <input id="fin" type="time" value={form.heure_fin ?? ""} onChange={(e) => maj("heure_fin", e.target.value || null)} className={CHAMP} aria-invalid={!!erreurs.heure_fin} />
        </Champ>
        <Champ id="duree" label="saisie.duree" erreur={erreurs.duree_min}>
          <input id="duree" type="number" inputMode="numeric" min={1} max={600} value={form.duree_min ?? ""} onChange={(e) => maj("duree_min", nombre(e.target.value))} className={CHAMP} aria-invalid={!!erreurs.duree_min} />
        </Champ>
        <Champ id="pseudo" label="saisie.pseudo">
          <input id="pseudo" maxLength={40} value={form.pseudo ?? ""} onChange={(e) => maj("pseudo", e.target.value)} className={CHAMP} autoComplete="nickname" />
        </Champ>
      </fieldset>

      <fieldset className="space-y-s2">
        <legend className="sf-h3 mb-s2"><T k="saisie.eau" /></legend>
        <Puces
          options={Object.fromEntries(POLLUTIONS.map((p) => [p.cle, libelleL(langue, "pollution", p.cle)]))}
          actives={POLLUTIONS.map((p) => p.cle).filter((k) => form.pollution?.[k as keyof typeof form.pollution] === true)}
          onBasculer={(k, on) => maj("pollution", { ...form.pollution, [k]: on })}
        />
        <label htmlFor="dechets-desc" className="sf-small block"><T k="saisie.dechetsVus" /></label>
        <input id="dechets-desc" maxLength={200} value={form.pollution?.dechets_description ?? ""} placeholder={t("saisie.dechetsPlaceholder")}
          onChange={(e) => maj("pollution", { ...form.pollution, dechets_description: e.target.value || null })} className={CHAMP} />
        <label htmlFor="pollution-autre" className="sf-small block"><T k="saisie.autrePollution" /></label>
        <input id="pollution-autre" maxLength={200} value={form.pollution?.autre ?? ""} placeholder={t("saisie.autrePlaceholder")}
          onChange={(e) => maj("pollution", { ...form.pollution, autre: e.target.value || null })} className={CHAMP} />
      </fieldset>

      <fieldset className="grid grid-cols-2 gap-s3 sm:grid-cols-5">
        <legend className="sf-h3 mb-s2"><T k="saisie.monde" /></legend>
        {([["pratiquants", "saisie.pratiquants"], ["baigneurs", "saisie.baigneurs"], ["bateaux_peche", "saisie.bateauxPeche"], ["bateaux_loisir", "saisie.bateauxLoisir"], ["bateaux_voile", "saisie.voiliers"]] as const).map(([k, l]) => (
          <Champ key={k} id={k} label={l}>
            <input id={k} type="number" inputMode="numeric" min={0} value={form.frequentation?.[k] ?? ""}
              onChange={(e) => maj("frequentation", { ...form.frequentation, [k]: nombre(e.target.value) })} className={CHAMP} />
          </Champ>
        ))}
      </fieldset>

      <fieldset className="space-y-s2">
        <legend className="sf-h3 mb-s2"><T k="saisie.produits" /></legend>
        <Puces
          options={Object.fromEntries(Object.keys(PRODUITS).map((k) => [k, libelleL(langue, "produit", k)]))}
          actives={form.produits ?? []}
          onBasculer={(k, on) =>
            maj("produits", on ? (k === "aucun" ? ["aucun"] : [...(form.produits ?? []).filter((p) => p !== "aucun"), k]) : (form.produits ?? []).filter((p) => p !== k))
          }
        />
      </fieldset>

      <Champ id="commentaire" label="saisie.motDePlus">
        <textarea id="commentaire" rows={3} maxLength={1000} value={form.commentaire ?? ""} onChange={(e) => maj("commentaire", e.target.value)} className={CHAMP} />
      </Champ>

      <div className="flex flex-wrap gap-s3">
        <button type="submit" className="sf-btn sf-btn--a11y"><T k="saisie.voirApercu" /></button>
        <button type="button" onClick={() => setEtape("recit")} className="sf-btn sf-btn--ghost"><T k="saisie.revenir" /></button>
      </div>
      {Object.keys(erreurs).length > 0 && <p className="sf-small text-texte-doux"><T k="saisie.obligatoires" /></p>}
    </form>
  );
}

const CHAMP = "min-h-11 w-full rounded-btn border-2 border-bordure bg-surface px-s2 py-1 focus:border-blue aria-[invalid=true]:border-erreur";

function Champ({ id, label, erreur, className = "", children }: { id: string; label: Cle; erreur?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="sf-caption mb-1 block"><T k={label} /></label>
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

function Ligne({ nom, valeur }: { nom: Cle; valeur: string }) {
  return (
    <div>
      <dt className="sf-caption uppercase text-texte-doux"><T k={nom} /></dt>
      <dd>{valeur}</dd>
    </div>
  );
}
