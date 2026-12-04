import Link from "next/link";
import { Suspense } from "react";
import { BasculeLangue } from "./BasculeLangue";
import { BasculeTheme } from "./BasculeTheme";
import { LienCompte, LienCompteStatique } from "./LienCompte";
import { NavPrincipale, NavStatique } from "./NavPrincipale";

/** En-tête commun à toutes les pages : marque, navigation, compte, bascules de langue et de thème. */
export function EnTete() {
  return (
    <header className="sf-entete">
      <div className="sf-container sf-entete__barre">
        <Link className="sf-marque" href="/">
          Surfrider <span>App</span>
        </Link>
        <Suspense fallback={<NavStatique />}>
          <NavPrincipale />
        </Suspense>
        <div className="sf-bascules">
          <Suspense fallback={<LienCompteStatique />}>
            <LienCompte />
          </Suspense>
          <BasculeLangue />
          <BasculeTheme />
        </div>
      </div>
    </header>
  );
}
