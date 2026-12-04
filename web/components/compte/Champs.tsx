"use client";
// Briques de formulaire des pages de compte : libellé au-dessus, aide sous le libellé, erreur sous le champ
// (reliées par aria-describedby), mot de passe avec bouton « Afficher ». Fenêtre de confirmation en <dialog>.
import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { T } from "@/components/i18n/T";
import { useT } from "@/lib/i18n/client";
import type { Cle } from "@/lib/i18n";

/** Bouton d'action destructrice : contour et texte rouges (lisibles dans les deux thèmes), corail au survol comme les autres. */
export const DANGER = "sf-btn sf-btn--ghost text-erreur shadow-[inset_0_0_0_2px_var(--sf-bad)] hover:text-navy hover:shadow-none focus-visible:text-navy";

export const CHAMP = "min-h-11 w-full rounded-btn border-2 border-bordure bg-surface px-s2 py-1 text-texte focus:border-blue aria-[invalid=true]:border-erreur";

type PropsChamp = Omit<InputHTMLAttributes<HTMLInputElement>, "id"> & {
  id: string;
  label: Cle;
  aide?: Cle;
  erreur?: string | null;
};

/** Champ texte avec libellé, aide et erreur. */
export function Champ({ id, label, aide, erreur, className = "", ...input }: PropsChamp) {
  const decrit = [aide && `${id}-aide`, erreur && `${id}-err`].filter(Boolean).join(" ") || undefined;
  return (
    <div className={`space-y-1 ${className}`}>
      <label htmlFor={id} className="sf-caption block"><T k={label} /></label>
      {aide && <p id={`${id}-aide`} className="sf-micro text-texte-doux"><T k={aide} /></p>}
      <input id={id} className={CHAMP} aria-invalid={erreur ? true : undefined} aria-describedby={decrit} {...input} />
      {erreur && <p id={`${id}-err`} className="sf-small font-bold text-erreur">{erreur}</p>}
    </div>
  );
}

/** Mot de passe, avec un bouton pour l'afficher (même cible de 44 px que le reste). */
export function ChampMotDePasse({ id, label, aide, erreur, className = "", ...input }: PropsChamp) {
  const [visible, setVisible] = useState(false);
  const t = useT();
  const decrit = [aide && `${id}-aide`, erreur && `${id}-err`].filter(Boolean).join(" ") || undefined;
  return (
    <div className={`space-y-1 ${className}`}>
      <label htmlFor={id} className="sf-caption block"><T k={label} /></label>
      {aide && <p id={`${id}-aide`} className="sf-micro text-texte-doux"><T k={aide} /></p>}
      <div className="flex gap-s1">
        <input id={id} type={visible ? "text" : "password"} className={CHAMP} aria-invalid={erreur ? true : undefined} aria-describedby={decrit}
          autoCapitalize="none" autoCorrect="off" spellCheck={false} {...input} />
        <button type="button" className="sf-btn sf-btn--ghost shrink-0 px-s2" aria-controls={id}
          onClick={() => setVisible((v) => !v)}>
          {t(visible ? "compte.masquer" : "compte.afficher")}
        </button>
      </div>
      {erreur && <p id={`${id}-err`} className="sf-small font-bold text-erreur">{erreur}</p>}
    </div>
  );
}

/** Message de réussite ou d'erreur d'un formulaire (annoncé par les lecteurs d'écran). */
export function Retour({ message }: { message: { ok: boolean; texte: string } | null }) {
  if (!message) return null;
  return message.ok
    ? <p role="status" className="sf-small font-bold text-ok">{message.texte}</p>
    : <p role="alert" className="sf-small font-bold text-erreur">{message.texte}</p>;
}

/**
 * Fenêtre de confirmation (<dialog> modal : focus piégé, Échap pour annuler). Le bouton de confirmation
 * est rouge quand l'action est destructrice. `enfants` peut porter un champ (mot de passe, rôle…).
 */
export function Confirmation({
  ouverte, titre, texte, confirmer, destructif = false, occupe = false, onConfirmer, onAnnuler, children,
}: {
  ouverte: boolean;
  titre: ReactNode;
  texte?: ReactNode;
  confirmer: ReactNode;
  destructif?: boolean;
  occupe?: boolean;
  onConfirmer: () => void;
  onAnnuler: () => void;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (ouverte && !d.open) d.showModal();
    if (!ouverte && d.open) d.close();
  }, [ouverte]);
  return (
    <dialog ref={ref} aria-labelledby={`${id}-t`} aria-describedby={texte ? `${id}-d` : undefined}
      onCancel={(e) => { e.preventDefault(); if (!occupe) onAnnuler(); }}
      className="sf-popup m-auto w-[min(92vw,480px)] bg-surface p-s4 text-texte backdrop:bg-abyss/60">
      <form method="dialog" className="space-y-s3" onSubmit={(e) => { e.preventDefault(); onConfirmer(); }}>
        <h2 id={`${id}-t`} className="sf-h3">{titre}</h2>
        {texte && <p id={`${id}-d`} className="sf-small">{texte}</p>}
        {children}
        <div className="flex flex-wrap justify-end gap-s2 pt-s1">
          <button type="button" className="sf-btn sf-btn--ghost" onClick={onAnnuler} disabled={occupe}><T k="compte.annuler" /></button>
          <button type="submit" className={destructif ? DANGER : "sf-btn"} disabled={occupe} autoFocus={!children}>
            {occupe ? <T k="compte.envoi" /> : confirmer}
          </button>
        </div>
      </form>
    </dialog>
  );
}
