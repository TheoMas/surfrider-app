"use client";
// Langue courante côté client, pour ce que <T> ne peut pas couvrir : attributs (placeholder, aria-label),
// options d'une liste, messages construits au clic. Suit data-lang de <html> (script de démarrage, bouton,
// autre onglet). Pendant l'hydratation, le français : le texte bascule juste après si l'anglais est choisi.
import { useCallback, useSyncExternalStore } from "react";
import { CLE_LANGUE, texte, type Cle, type Langue } from ".";

const lire = (): Langue => (document.documentElement.dataset.lang === "en" ? "en" : "fr");

function abonner(rappel: () => void) {
  const obs = new MutationObserver(rappel);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-lang"] });
  const surStockage = (e: StorageEvent) => {
    if (e.key === CLE_LANGUE && (e.newValue === "fr" || e.newValue === "en")) choisirLangue(e.newValue, false);
  };
  window.addEventListener("storage", surStockage);
  return () => {
    obs.disconnect();
    window.removeEventListener("storage", surStockage);
  };
}

export function useLangue(): Langue {
  return useSyncExternalStore(abonner, lire, () => "fr");
}

/** t(clé, valeurs) dans la langue courante. */
export function useT() {
  const langue = useLangue();
  return useCallback((cle: Cle, valeurs?: Record<string, string | number>) => texte(langue, cle, valeurs), [langue]);
}

export function choisirLangue(l: Langue, retenir = true) {
  document.documentElement.dataset.lang = l;
  document.documentElement.lang = l;
  if (retenir) try { localStorage.setItem(CLE_LANGUE, l); } catch { /* navigation privée : choix non retenu */ }
}
