"use client";
// Déclaration de symptômes : données de santé (RGPD art. 9). Seul l'appareil qui a créé la fiche peut
// les déclarer, avec un consentement explicite (case NON cochée par défaut). Elles ne s'affichent
// nulle part en public : seul l'export réservé à Surfrider les contient.
// La section n'apparaît que sur une fiche de « mes sessions » : sur une fiche venue de curl, du MCP ou
// d'un autre téléphone, DocAgent répondrait 403 de toute façon.
import { useEffect, useState } from "react";
import { api, ErreurApi } from "@/lib/api/navigateur";
import { identifiantAppareil } from "@/lib/appareil";
import { SYMPTOMES } from "@/lib/format";

const CASES = SYMPTOMES.filter((s) => s.cle !== "autre");
const AUTRE = SYMPTOMES.find((s) => s.cle === "autre")?.libelle ?? "Autre";

/** Section complète, affichée seulement si la fiche a été envoyée depuis cet appareil. */
export function SectionSymptomes({ sessionId }: { sessionId: string }) {
  const [mienne, setMienne] = useState<boolean | null>(null);
  useEffect(() => {
    let actif = true;
    api
      .mesSessions(identifiantAppareil())
      .then((r) => actif && setMienne(r.some((s) => s.id === sessionId)))
      .catch(() => actif && setMienne(false));
    return () => { actif = false; };
  }, [sessionId]);
  if (!mienne) return null;
  return (
    <section aria-labelledby="symptomes" className="space-y-s3 border-t border-bordure pt-s5">
      <h2 id="symptomes" className="sf-h3">Un souci de santé après la session ?</h2>
      <p className="sf-small text-texte-doux">
        Otites, troubles digestifs et irritations de la peau sont les maux les plus déclarés par les surfeurs.
        Les signaler aide Surfrider à relier qualité de l&apos;eau et santé.
      </p>
      <FormSymptomes sessionId={sessionId} />
    </section>
  );
}

export function FormSymptomes({ sessionId }: { sessionId: string }) {
  const [choix, setChoix] = useState<Record<string, boolean>>(() => Object.fromEntries(CASES.map((c) => [c.cle, false])));
  const [autre, setAutre] = useState("");
  const [consentement, setConsentement] = useState(false);
  const [etat, setEtat] = useState<"saisie" | "envoi" | "ok" | { erreur: string }>("saisie");

  async function envoyer(e: React.FormEvent) {
    e.preventDefault();
    setEtat("envoi");
    try {
      await api.declarerSymptomes(sessionId, identifiantAppareil(), { ...choix, autre: autre.trim() || null });
      setEtat("ok");
    } catch (err) {
      setEtat({ erreur: err instanceof ErreurApi && err.status === 403 ? "Seul le téléphone qui a envoyé cette fiche peut y déclarer des symptômes." : (err as Error).message });
    }
  }

  if (etat === "ok") return <p role="status" className="sf-texte">Merci. Vos symptômes sont enregistrés à part, et ne seront jamais affichés publiquement.</p>;

  const rien = !Object.values(choix).some(Boolean) && !autre.trim();
  return (
    <form onSubmit={envoyer} className="space-y-s3">
      <fieldset className="space-y-s2">
        <legend className="sf-small mb-s2">Ressenti après la session (facultatif) :</legend>
        {CASES.map((c) => (
          <label key={c.cle} className="flex min-h-11 items-center gap-s2">
            <input type="checkbox" className="size-5 accent-[var(--sf-blue)]" checked={!!choix[c.cle]} onChange={(e) => setChoix({ ...choix, [c.cle]: e.target.checked })} />
            {c.libelle}
          </label>
        ))}
        <label htmlFor="autre-symptome" className="sf-small block">{AUTRE}</label>
        <input id="autre-symptome" maxLength={200} value={autre} onChange={(e) => setAutre(e.target.value)} className="min-h-11 w-full rounded-btn border-2 border-bordure px-s2" />
      </fieldset>
      <label className="flex items-start gap-s2 rounded-btn bg-mist p-s3 sf-small">
        <input type="checkbox" required className="mt-1 size-5 shrink-0 accent-[var(--sf-blue)]" checked={consentement} onChange={(e) => setConsentement(e.target.checked)} />
        <span>
          J&apos;accepte que ces informations de santé soient enregistrées par l&apos;équipe de Surfrider App (projet étudiant,
          sans lien officiel avec Surfrider Foundation Europe) pour étudier le lien entre qualité de l&apos;eau et santé
          des pratiquants. Elles ne sont jamais affichées publiquement et sont supprimées à la
          fin de l&apos;évaluation du projet.
        </span>
      </label>
      {typeof etat === "object" && <p role="alert" className="sf-small font-bold text-erreur">{etat.erreur}</p>}
      <button type="submit" disabled={!consentement || rien || etat === "envoi"} className="sf-btn sf-btn--a11y">
        {etat === "envoi" ? "Envoi…" : "Déclarer"}
      </button>
    </form>
  );
}
