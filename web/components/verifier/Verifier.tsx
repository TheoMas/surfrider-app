"use client";
// Info ou intox : un texte → score de fiabilité sur 100, verdict, critères notés sur 10 (avec citations),
// marge d'incertitude (écart entre deux modèles qui notent chacun de leur côté). POST /api/ia/fiabilite.
// N'enregistre rien. C'est une aide à la lecture critique, pas un verdict sur la vérité.
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api/navigateur";
import type { Fiabilite } from "@/lib/api/types";
import { ErreurIa, lireErreur, useAttente } from "./ErreurIa";
import seed from "../../../api/seed/exemples-fiabilite.json";

const MAX = 5000;
type Exemple = { id: string; titre: string; texte: string };
const EXEMPLES = (seed as { exemples: Exemple[] }).exemples.map(({ id, titre, texte }) => ({ id, titre, texte })); // « attendu » n'est jamais montré ni envoyé

type Resultat = NonNullable<Fiabilite["fiabilite"]>;

/** Même clé que components/bulle/PanneauAssistant : texte et résultat venus de l'assistant du site. */
const CLE_VERIFIER_ASSISTANT = "sf-verifier-assistant";

export function Verifier() {
  const [texte, setTexte] = useState("");
  const [erreurChamp, setErreurChamp] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [resultat, setResultat] = useState<{ r: Resultat; mode: string | undefined } | null>(null);
  const [erreur, setErreur] = useState<{ message: string; jusqua: number | null } | null>(null);
  const reste = useAttente(erreur?.jusqua ?? null);
  const ctrl = useRef<AbortController | null>(null);
  const resultatRef = useRef<HTMLDivElement>(null);

  // Arrivée depuis la bulle : le texte vérifié et son résultat s'affichent tels quels, une fois.
  // Sans résultat (carte d'une ancienne version), l'analyse est relancée sur ce texte.
  useEffect(() => {
    let venu: { texte?: string; resultat?: Resultat | null; mode?: string } | null = null;
    try {
      venu = JSON.parse(sessionStorage.getItem(CLE_VERIFIER_ASSISTANT) ?? "null");
      sessionStorage.removeItem(CLE_VERIFIER_ASSISTANT);
    } catch { /* navigation privée ou contenu illisible */ }
    if (!venu?.texte) return;
    const { texte: t, resultat: r, mode } = venu;
    Promise.resolve().then(() => {
      setTexte(t ?? "");
      if (r) {
        setResultat({ r, mode });
        requestAnimationFrame(() => resultatRef.current?.focus());
      } else if (t) {
        verifier(t);
      }
    });
  }, []); // une seule fois, à l'arrivée sur la page

  async function verifier(t: string) {
    const propre = t.trim();
    if (!propre) return setErreurChamp("Collez ou écrivez le texte à vérifier.");
    if (propre.length > MAX) return setErreurChamp(`Texte trop long : ${propre.length} caractères, ${MAX} au plus.`);
    setErreurChamp(null);
    setErreur(null);
    setResultat(null);
    setOccupe(true);
    ctrl.current = new AbortController();
    try {
      const r = await api.fiabilite(propre, ctrl.current.signal);
      if (!r.fiabilite) throw new Error("Le serveur n'a pas renvoyé de score.");
      setResultat({ r: r.fiabilite, mode: r.run?.mode });
      requestAnimationFrame(() => resultatRef.current?.focus());
    } catch (e) {
      if (!ctrl.current?.signal.aborted) setErreur(e instanceof Error && !("status" in e) ? { message: e.message, jusqua: null } : lireErreur(e));
    } finally {
      setOccupe(false);
      ctrl.current = null;
    }
  }

  const bloque = occupe || reste > 0;
  return (
    <div className="space-y-s5">
      <section aria-labelledby="exemples" className="space-y-s2">
        <h2 id="exemples" className="sf-h3">Essayez un exemple</h2>
        <ul className="grid gap-s2 sm:grid-cols-3">
          {EXEMPLES.map((ex) => (
            <li key={ex.id}>
              <button
                type="button" disabled={bloque}
                onClick={() => { setTexte(ex.texte); verifier(ex.texte); }}
                className="flex h-full min-h-11 w-full items-center rounded-btn border-2 border-bordure bg-surface p-s2 text-left sf-small font-bold text-texte transition-colors hover:border-blue active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55"
              >
                {ex.titre}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <form noValidate className="space-y-s2" onSubmit={(e) => { e.preventDefault(); verifier(texte); }}>
        <label htmlFor="texte" className="sf-h3 block">Ou collez votre texte</label>
        <p id="aide-texte" className="sf-small text-texte-doux">Un message, un article, une rumeur sur l&apos;eau ou la plage. {MAX} caractères au plus.</p>
        <textarea
          id="texte" rows={7} value={texte} maxLength={MAX + 500}
          onChange={(e) => { setTexte(e.target.value); if (erreurChamp) setErreurChamp(null); }}
          aria-describedby={`aide-texte compteur${erreurChamp ? " texte-erreur" : ""}`} aria-invalid={!!erreurChamp}
          className="w-full rounded-btn border-2 border-bordure bg-surface p-s2 focus:border-blue aria-[invalid=true]:border-erreur"
        />
        <div className="flex flex-wrap items-start justify-between gap-s2">
          {erreurChamp ? <p id="texte-erreur" className="sf-micro font-bold text-erreur">{erreurChamp}</p> : <span />}
          <p id="compteur" className={`sf-micro tabular-nums ${texte.length > MAX ? "font-bold text-erreur" : "text-texte-doux"}`}>{texte.length} / {MAX}</p>
        </div>
        <div className="flex flex-wrap items-center gap-s3">
          <button type="submit" disabled={bloque} className="sf-btn sf-btn--a11y">{occupe ? "Vérification…" : "Vérifier le texte"}</button>
          {occupe && <button type="button" className="sf-btn sf-btn--ghost" onClick={() => ctrl.current?.abort()}>Annuler</button>}
        </div>
      </form>

      <div aria-live="polite" className="space-y-s3">
        {occupe && <Chargement />}
        {erreur && <ErreurIa message={erreur.message} reste={reste} />}
      </div>

      {resultat && (
        <div ref={resultatRef} tabIndex={-1} className="outline-none">
          <Resultat r={resultat.r} mode={resultat.mode} />
        </div>
      )}

      <Avertissement />
    </div>
  );
}

function Chargement() {
  return (
    <div className="space-y-s2" role="status">
      <p className="sf-small">Deux modèles lisent le texte et notent chaque critère, chacun de son côté. Comptez jusqu&apos;à une minute.</p>
      <div className="h-24 animate-pulse rounded-btn bg-mist motion-reduce:animate-none" aria-hidden />
      <div className="h-40 animate-pulse rounded-btn bg-mist motion-reduce:animate-none" aria-hidden />
    </div>
  );
}

/** Couleur du verdict (jamais seule : le mot est toujours écrit). Rôles ok / warn / bad du thème. */
function ton(verdict: string) {
  if (verdict.startsWith("plutôt fiable")) return { trait: "border-ok", texte: "text-ok" };
  if (verdict.startsWith("douteux")) return { trait: "border-bad", texte: "text-bad" };
  return { trait: "border-warn", texte: "text-warn" };
}

function Resultat({ r, mode }: { r: Resultat; mode: string | undefined }) {
  const t = ton(r.verdict);
  const marge = r.incertitude_points;
  const bas = Math.max(0, r.score_global - (marge ?? 0));
  const haut = Math.min(100, r.score_global + (marge ?? 0));
  return (
    <article aria-labelledby="verdict" className="space-y-s5">
      <section className={`space-y-s3 rounded-btn border-l-8 bg-mist p-s3 sm:p-s4 ${t.trait}`}>
        <p className="sf-caption uppercase text-texte-doux">Verdict</p>
        <h2 id="verdict" className={`sf-h2 ${t.texte}`}>{r.verdict}</h2>
        <p className="sf-h4 tabular-nums">
          Score : {r.score_global} / 100
          {marge != null ? <span className="font-normal"> · marge d&apos;incertitude ± {marge} points</span> : <span className="font-normal"> · marge d&apos;incertitude non mesurée</span>}
        </p>
        <Echelle score={r.score_global} bas={bas} haut={haut} />
        <p className="sf-small text-texte-doux">
          {marge != null
            ? `Le score réel se situe probablement entre ${bas} et ${haut}. Plus la marge est large, plus les deux modèles sont en désaccord.`
            : r.avis_independants <= 1
              ? "Un seul avis disponible : la marge d'incertitude ne peut pas être mesurée."
              : null}
        </p>
        {mode && mode !== "ia" && (
          <p className="sf-small font-bold">Analyse sans modèle (indices de surface seulement) : les modèles étaient indisponibles.</p>
        )}
      </section>

      <section aria-labelledby="criteres" className="space-y-s3">
        <h2 id="criteres" className="sf-h3">Critère par critère</h2>
        <ul className="grid gap-s3 md:grid-cols-2">
          {r.criteres.map((c) => (
            <li key={c.id} className="space-y-s2 rounded-btn border-2 border-bordure bg-surface p-s3">
              <div className="flex items-baseline justify-between gap-s2">
                <h3 className="sf-h4">{c.nom}</h3>
                <p className="sf-h4 shrink-0 tabular-nums">{String(c.score).replace(".", ",")} / 10</p>
              </div>
              <p className="sf-micro text-texte-doux">Poids dans le score : {c.poids}</p>
              <p className="sf-small">{c.justification}</p>
              {c.avis.length === 2 && (
                <p className="sf-micro">
                  Modèle principal : {c.avis[0].score}/10 · modèle relecteur : {c.avis[1].score}/10
                  {c.ecart != null && c.ecart >= 3 && <strong> · désaccord</strong>}
                </p>
              )}
              {c.extraits.length > 0 && (
                <ul className="space-y-1">
                  {c.extraits.map((x) => <li key={x} className="border-l-4 border-sky pl-s2 sf-micro italic">« {x} »</li>)}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </section>

      {r.incertitudes.length > 0 && (
        <section aria-labelledby="limites" className="space-y-s2">
          <h2 id="limites" className="sf-h3">Ce qui reste incertain</h2>
          <ul className="list-disc space-y-1 pl-5 sf-small">{r.incertitudes.map((x) => <li key={x}>{masquerModeles(x)}</li>)}</ul>
        </section>
      )}

      <details className="sf-small">
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-bold">Comment le score est calculé</summary>
        <p className="mt-s2 text-texte-doux">{r.methode}.</p>
      </details>
    </article>
  );
}

/** Les messages d'incertitude peuvent citer l'identifiant d'un modèle : on parle de rôles, pas de machines. */
const masquerModeles = (x: string) => x.replace(/\(([^)]*\/10 pour [^)]*)\)/g, "(notes des deux modèles très différentes)").replace(/Un seul modèle disponible \([^)]*\)/, "Un seul modèle disponible");

export function Avertissement() {
  return (
    <p className="rounded-btn bg-mist p-s3 sf-small">
      <strong>Une aide, pas une vérité.</strong> Ce score mesure des indices (sources citées, chiffres précis, ton,
      nuance, cohérence), pas l&apos;exactitude des faits. Vérifiez auprès de sources officielles avant de partager.
    </p>
  );
}

/** Échelle 0-100 avec les seuils des verdicts et la plage score ± incertitude. */
function Echelle({ score, bas, haut }: { score: number; bas: number; haut: number }) {
  return (
    <div aria-hidden className="pt-s2">
      <div className="relative h-3 rounded-pill bg-surface ring-1 ring-bordure">
        <div className="absolute inset-y-0 rounded-pill bg-badge" style={{ left: `${bas}%`, width: `${Math.max(1, haut - bas)}%` }} />
        <div className="absolute -top-1 h-5 w-1 -translate-x-1/2 rounded-pill bg-texte" style={{ left: `${score}%` }} />
        <div className="absolute inset-y-0 w-px bg-texte/40" style={{ left: "45%" }} />
        <div className="absolute inset-y-0 w-px bg-texte/40" style={{ left: "70%" }} />
      </div>
      <div className="relative mt-1 h-5 sf-micro text-texte-doux">
        <span className="absolute left-0">douteux</span>
        <span className="absolute -translate-x-1/2" style={{ left: "57.5%" }}>à vérifier</span>
        <span className="absolute right-0">plutôt fiable</span>
      </div>
    </div>
  );
}
