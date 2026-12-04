import Link from "next/link";
import { Suspense } from "react";
import { BasculeLangue } from "./BasculeLangue";
import { BasculeTheme } from "./BasculeTheme";
import { NavPrincipale, NavStatique } from "./NavPrincipale";

/** En-tête commun à toutes les pages (web et /docagent) : marque, navigation, bascule de thème. */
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
          <BasculeLangue />
          <BasculeTheme />
        </div>
      </div>
    </header>
  );
}
