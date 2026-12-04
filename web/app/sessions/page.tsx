import type { Metadata } from "next";
import Link from "next/link";
import { MesSessions } from "@/components/sessions/MesSessions";
import { T } from "@/components/i18n/T";

export const metadata: Metadata = {
  title: "Mes sessions",
  description: "Vos sessions : celles de votre compte sur tous vos appareils, ou celles de cet appareil, et celles qui attendent le réseau.",
};

export default function PageMesSessions() {
  return (
    <div className="bg-mist">
      <div className="sf-container py-s6">
        <div className="mb-s5 flex flex-wrap items-end justify-between gap-s3">
          <h1 className="sf-h1"><T k="mes.titre" /></h1>
          <Link href="/session/nouvelle" className="sf-btn sf-btn--a11y"><T k="mes.nouvelle" /></Link>
        </div>
        {/* Compte ou appareil : décidé dans le navigateur (useCompte), pour que la page marche aussi hors ligne. */}
        <MesSessions />
      </div>
    </div>
  );
}
