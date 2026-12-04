"use client";
// Bouton FR / EN, à côté de la bascule de thème. Il affiche la langue vers laquelle il bascule.
import { T } from "@/components/i18n/T";
import { choisirLangue, useLangue } from "@/lib/i18n/client";

export function BasculeLangue() {
  const langue = useLangue();
  const autre = langue === "fr" ? "en" : "fr";
  return (
    <button type="button" className="sf-bascule sf-bascule--langue" onClick={() => choisirLangue(autre)} lang={autre}
      aria-label={autre === "en" ? "English version" : "Version française"} title={autre === "en" ? "English version" : "Version française"}>
      <span aria-hidden="true" className="sf-caption"><T k="coquille.langueCourt" /></span>
    </button>
  );
}
