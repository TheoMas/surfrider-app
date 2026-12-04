import type { Metadata } from "next";
import Link from "next/link";
import { MesSessions } from "@/components/sessions/MesSessions";

export const metadata: Metadata = {
  title: "Mes sessions",
  description: "Les sessions envoyées depuis cet appareil, et celles qui attendent le réseau.",
};

export default function PageMesSessions() {
  return (
    <div className="bg-mist">
      <div className="sf-container py-s6">
        <div className="mb-s5 flex flex-wrap items-end justify-between gap-s3">
          <h1 className="sf-h1">Mes sessions</h1>
          <Link href="/session/nouvelle" className="sf-btn sf-btn--a11y">Nouvelle session</Link>
        </div>
        <p className="sf-small mb-s4 text-texte-doux">
          Sans compte : l&apos;appli reconnaît cet appareil par un identifiant anonyme, gardé dans le navigateur.
        </p>
        <MesSessions />
      </div>
    </div>
  );
}
