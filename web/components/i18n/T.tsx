// Texte bilingue, utilisable côté serveur comme côté client, sans JavaScript : les deux langues sont
// rendues, et une règle CSS (globals.css, html[data-lang]) n'affiche que la langue choisie. Pas de flash
// au chargement, et ça marche hors ligne.
import type { ReactNode } from "react";
import { texte, type Cle } from "@/lib/i18n";

/** Texte d'une clé des dictionnaires (fr.ts, en.ts), avec ses valeurs {x}. */
export function T({ k, v }: { k: Cle; v?: Record<string, string | number> }) {
  return <Bi fr={texte("fr", k, v)} en={texte("en", k, v)} />;
}

/** Deux contenus déjà prêts, un par langue (dates, nombres formatés…). */
export function Bi({ fr, en }: { fr: ReactNode; en: ReactNode }) {
  return (
    <>
      <span lang="fr" className="sf-l-fr">{fr}</span>
      <span lang="en" className="sf-l-en">{en}</span>
    </>
  );
}
