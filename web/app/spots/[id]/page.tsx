import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ConditionsSpot } from "@/components/ConditionsSpot";
import { CarteSession } from "@/components/sessions/CarteSession";
import * as serveur from "@/lib/api/serveur";

export const metadata: Metadata = { title: "Spot" };

const QUALITE: Record<string, string> = { excellente: "Excellente", bonne: "Bonne", suffisante: "Suffisante", insuffisante: "Insuffisante" };

export default function PageSpot({ params }: PageProps<"/spots/[id]">) {
  return (
    <Suspense fallback={<div className="sf-container py-s6"><p className="sf-small">Chargement du spot…</p></div>}>
      <Spot params={params} />
    </Suspense>
  );
}

async function Spot({ params }: { params: PageProps<"/spots/[id]">["params"] }) {
  const { id } = await params;
  const s = await serveur.spot(id).catch(() => undefined);
  if (s === undefined) return <div className="sf-container py-s6"><p role="alert" className="sf-small font-bold">Spot momentanément indisponible.</p></div>;
  if (!s) notFound();
  const signale = s.pollution_signalee;
  const total = signale.dechets + signale.eau_trouble + signale.odeur + signale.mousse_ou_irisation;
  return (
    <>
      <section className="sf-container py-s6">
        <p className="sf-caption uppercase text-blue">{s.ville}</p>
        <h1 className="sf-h1 mb-s5">{s.nom}</h1>
        <div className="grid gap-s5 lg:grid-cols-2">
          <div className="space-y-s3">
            <h2 className="sf-h3">Conditions</h2>
            <ConditionsSpot conditions={s.conditions} />
            {s.conditions?.maree && (s.conditions.maree.pleine_mer || s.conditions.maree.basse_mer) && (
              <p className="sf-small">
                Marée (indicative) : pleine mer {s.conditions.maree.pleine_mer ?? "—"}, basse mer {s.conditions.maree.basse_mer ?? "—"}
              </p>
            )}
          </div>
          <div className="space-y-s2">
            <h2 className="sf-h3">Qualité de l&apos;eau</h2>
            <p>
              Classement officiel :{" "}
              <strong>{s.qualite_officielle ? QUALITE[s.qualite_officielle] : "non disponible"}</strong>
              {s.site_officiel && <span className="text-navy/70"> (site « {s.site_officiel} »)</span>}
            </p>
            <p className="sf-small text-navy/70">
              Les prélèvements officiels n&apos;ont lieu qu&apos;en saison balnéaire. Les signalements des surfeurs couvrent toute l&apos;année.
            </p>
          </div>
        </div>
        <Link href={`/session/nouvelle?spot=${s.id}`} className="sf-btn sf-btn--a11y mt-s5">J&apos;ai surfé ici</Link>
      </section>

      <section aria-labelledby="signalements" className="bg-blue py-s6 text-white">
        <div className="sf-container">
          <h2 id="signalements" className="sf-h2 mb-s4">Pollution signalée</h2>
          {total === 0 ? (
            <p>Aucun signalement dans les dernières sessions.</p>
          ) : (
            <dl className="grid grid-cols-2 gap-s3 sm:grid-cols-4">
              {([["dechets", "Déchets"], ["eau_trouble", "Eau trouble"], ["odeur", "Odeur"], ["mousse_ou_irisation", "Mousse, irisation"]] as const).map(([k, l]) => (
                <div key={k}>
                  <dt className="sf-caption uppercase text-white/80">{l}</dt>
                  <dd className="sf-h2">{signale[k]}</dd>
                </div>
              ))}
            </dl>
          )}
          <p className="sf-micro mt-s3 text-white/80">Sur les {s.dernieres_sessions.length} dernières sessions.</p>
        </div>
      </section>

      <section aria-labelledby="dernieres" className="bg-mist py-s6">
        <div className="sf-container">
          <h2 id="dernieres" className="sf-h2 mb-s4">Dernières sessions</h2>
          {s.dernieres_sessions.length === 0 ? (
            <p>Pas encore de session ici. <Link href={`/session/nouvelle?spot=${s.id}`}>Soyez la première ou le premier.</Link></p>
          ) : (
            <ul className="grid gap-s3 sm:grid-cols-2 lg:grid-cols-3">
              {s.dernieres_sessions.map((x) => <li key={x.id}><CarteSession s={x} avecSpot={false} /></li>)}
            </ul>
          )}
        </div>
      </section>
    </>
  );
}
