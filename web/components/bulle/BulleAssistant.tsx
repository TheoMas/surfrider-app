"use client";
// Bulle de l'assistant du site, sur toutes les pages. Frugal : seul ce bouton est dans le code de chaque
// page ; le panneau (conversation, cartes, envoi de fiche) n'est téléchargé qu'au premier clic.
// Absente de /assistant, qui a déjà son propre assistant (rédaction sur un document).
import { lazy, Suspense, useState } from "react";
import { usePathname } from "next/navigation";
import { T } from "@/components/i18n/T";
import { useT } from "@/lib/i18n/client";

const Panneau = lazy(() => import("./PanneauAssistant"));

export function BulleAssistant() {
  const [ouvert, setOuvert] = useState(false);
  const [charge, setCharge] = useState(false); // panneau déjà téléchargé : on le garde monté (conversation conservée)
  const chemin = usePathname();
  const t = useT();
  if (chemin?.startsWith("/assistant")) return null;

  return (
    <>
      {!ouvert && (
        <button
          type="button"
          className="sf-bulle"
          aria-label={t("bulle.ouvrirAria")}
          aria-expanded={false}
          aria-controls="sf-panneau-assistant"
          onClick={() => { setCharge(true); setOuvert(true); }}
        >
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
          </svg>
          <span className="sf-bulle__texte"><T k="bulle.ouvrir" /></span>
        </button>
      )}
      {charge && (
        <Suspense fallback={null}>
          <Panneau ouvert={ouvert} fermer={() => setOuvert(false)} />
        </Suspense>
      )}
    </>
  );
}
