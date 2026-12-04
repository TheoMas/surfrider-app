import Link from "next/link";
import * as serveur from "@/lib/api/serveur";
import { CarteSession } from "./CarteSession";

/**
 * Les 10 dernières fiches publiques (toutes origines : web, curl, MCP, démo), avec leurs badges. C'est ici
 * qu'une fiche envoyée depuis un terminal apparaît sur le site. Rendu serveur, lu à chaque requête.
 */
export async function DernieresSessions({ spot, avecSpot = true }: { spot?: string; avecSpot?: boolean }) {
  let sessions;
  try {
    sessions = await serveur.sessions({ spot, limit: 10 });
  } catch {
    return <p role="alert" className="sf-small font-bold">Les dernières sessions sont momentanément indisponibles. Réessayez dans quelques instants.</p>;
  }
  if (sessions.length === 0)
    return (
      <p className="sf-texte">
        Pas encore de session {spot ? "ici" : "enregistrée"}.{" "}
        <Link href={spot ? `/session/nouvelle?spot=${spot}` : "/session/nouvelle"}>Racontez la vôtre.</Link>
      </p>
    );
  return (
    <ul className="grid gap-s3 sm:grid-cols-2 lg:grid-cols-3">
      {sessions.map((s) => <li key={s.id}><CarteSession s={s} avecSpot={avecSpot} /></li>)}
    </ul>
  );
}

/** Squelette aux proportions des cartes, pendant le chargement. */
export function DernieresSessionsSquelette() {
  return (
    <ul className="grid gap-s3 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
      {Array.from({ length: 3 }, (_, i) => <li key={i} className="h-[112px] animate-pulse rounded-btn bg-white/70 motion-reduce:animate-none" />)}
    </ul>
  );
}
