"use client";
// Déclaration de symptômes : données de santé (RGPD art. 9). Seul le propriétaire de la fiche peut
// les déclarer (cookie du compte, qui part tout seul, ou X-Appareil du créateur), avec un consentement
// explicite (case NON cochée par défaut). Elles ne s'affichent nulle part en public : seul l'export réservé à Surfrider les contient.
// Le formulaire n'apparaît que pour le propriétaire de la fiche (ActionsProprietaire) : son compte, ou
// l'appareil qui l'a créée. Ailleurs, l'API répondrait 403 de toute façon.
import { useState } from "react";
import { api, ErreurApi } from "@/lib/api/navigateur";
import { identifiantAppareil } from "@/lib/appareil";
import { SYMPTOMES } from "@/lib/format";
import { T } from "@/components/i18n/T";
import { useT } from "@/lib/i18n/client";

const CASES = SYMPTOMES.filter((s) => s.cle !== "autre");

export function FormSymptomes({ sessionId, onDeclare }: { sessionId: string; onDeclare?: () => void }) {
  const [choix, setChoix] = useState<Record<string, boolean>>(() => Object.fromEntries(CASES.map((c) => [c.cle, false])));
  const [autre, setAutre] = useState("");
  const [consentement, setConsentement] = useState(false);
  const [etat, setEtat] = useState<"saisie" | "envoi" | "ok" | { erreur: string }>("saisie");
  const t = useT();

  async function envoyer(e: React.FormEvent) {
    e.preventDefault();
    setEtat("envoi");
    try {
      await api.declarerSymptomes(sessionId, identifiantAppareil(), { ...choix, autre: autre.trim() || null });
      setEtat("ok");
      onDeclare?.();
    } catch (err) {
      setEtat({ erreur: err instanceof ErreurApi && err.status === 403 ? t("sympt.pasMienne") : (err as Error).message });
    }
  }

  if (etat === "ok") return <p role="status" className="sf-texte"><T k="sympt.merci" /></p>;

  const rien = !Object.values(choix).some(Boolean) && !autre.trim();
  return (
    <form onSubmit={envoyer} className="space-y-s3">
      <fieldset className="space-y-s2">
        <legend className="sf-small mb-s2"><T k="sympt.ressenti" /></legend>
        {CASES.map((c) => (
          <label key={c.cle} className="flex min-h-11 items-center gap-s2">
            <input type="checkbox" className="size-5 accent-[var(--sf-blue)]" checked={!!choix[c.cle]} onChange={(e) => setChoix({ ...choix, [c.cle]: e.target.checked })} />
            <T k={`symptome.${c.cle}` as "symptome.autre"} />
          </label>
        ))}
        <label htmlFor="autre-symptome" className="sf-small block"><T k="symptome.autre" /></label>
        <input id="autre-symptome" maxLength={200} value={autre} onChange={(e) => setAutre(e.target.value)} className="min-h-11 w-full rounded-btn border-2 border-bordure px-s2" />
      </fieldset>
      <label className="flex items-start gap-s2 rounded-btn bg-mist p-s3 sf-small">
        <input type="checkbox" required className="mt-1 size-5 shrink-0 accent-[var(--sf-blue)]" checked={consentement} onChange={(e) => setConsentement(e.target.checked)} />
        <span><T k="sympt.consentement" /></span>
      </label>
      {typeof etat === "object" && <p role="alert" className="sf-small font-bold text-erreur">{etat.erreur}</p>}
      <button type="submit" disabled={!consentement || rien || etat === "envoi"} className="sf-btn sf-btn--a11y">
        <T k={etat === "envoi" ? "sympt.envoi" : "sympt.declarer"} />
      </button>
    </form>
  );
}
