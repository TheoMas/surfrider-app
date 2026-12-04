import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ConditionsSpot } from "@/components/ConditionsSpot";
import { DernieresSessions, DernieresSessionsSquelette } from "@/components/sessions/DernieresSessions";
import * as serveur from "@/lib/api/serveur";
import { POLLUTIONS } from "@/lib/format";
import { Bi, T } from "@/components/i18n/T";
import { libelleL } from "@/lib/i18n";

export async function generateMetadata({ params }: PageProps<"/spots/[id]">): Promise<Metadata> {
  const { id } = await params;
  const nom = await serveur.nomSpot(id).catch(() => null);
  return nom
    ? { title: `Spot ${nom}`, description: `${nom} : houle, vent et eau du moment, qualité officielle de l'eau, dernières sessions et pollution observée.` }
    : { title: "Spot" };
}

export default function PageSpot({ params }: PageProps<"/spots/[id]">) {
  return (
    <Suspense fallback={<div className="sf-container py-s6"><p className="sf-small"><T k="spot.chargement" /></p></div>}>
      <Spot params={params} />
    </Suspense>
  );
}

async function Spot({ params }: { params: PageProps<"/spots/[id]">["params"] }) {
  const { id } = await params;
  const s = await serveur.spot(id).catch(() => undefined);
  if (s === undefined) return <div className="sf-container py-s6"><p role="alert" className="sf-small font-bold"><T k="spot.indispo" /></p></div>;
  if (!s) notFound();
  const signale = s.pollution_signalee;
  const total = signale.dechets + signale.eau_trouble + signale.odeur + signale.mousse_ou_irisation;
  return (
    <>
      <section className="sf-container py-s6">
        <p className="sf-caption uppercase text-accent">{s.ville}</p>
        <h1 className="sf-h1 mb-s5">{s.nom}</h1>
        <div className="grid gap-s5 lg:grid-cols-2">
          <div className="space-y-s3">
            <h2 className="sf-h3"><T k="spot.conditions" /></h2>
            <ConditionsSpot conditions={s.conditions} detail />
            {s.conditions?.maree && (s.conditions.maree.pleine_mer || s.conditions.maree.basse_mer) && (
              <p className="sf-small">
                <T k="spot.maree" v={{ p: s.conditions.maree.pleine_mer ?? "—", b: s.conditions.maree.basse_mer ?? "—" }} />
              </p>
            )}
          </div>
          <div className="space-y-s2">
            <h2 className="sf-h3"><T k="spot.qualite" /></h2>
            <p>
              <T k="spot.classement" />{" "}
              <strong>{s.qualite_officielle ? <Bi fr={libelleL("fr", "qualite", s.qualite_officielle)} en={libelleL("en", "qualite", s.qualite_officielle)} /> : <T k="spot.nonDispo" />}</strong>
              {s.site_officiel && <span className="text-texte-doux"><T k="spot.site" v={{ s: s.site_officiel }} /></span>}
            </p>
            <p className="sf-small text-texte-doux"><T k="spot.saison" /></p>
          </div>
        </div>
        <Link href={`/session/nouvelle?spot=${s.id}`} className="sf-btn sf-btn--a11y mt-s5"><T k="spot.jaiSurfe" /></Link>
      </section>

      <section aria-labelledby="signalements" className="bg-blue py-s6 text-white">
        <div className="sf-container">
          <h2 id="signalements" className="sf-h2 mb-s4"><T k="spot.pollution" /></h2>
          {total === 0 ? (
            <p><T k="spot.aucunSignalement" /></p>
          ) : (
            <dl className="grid grid-cols-2 gap-s3 sm:grid-cols-4">
              {POLLUTIONS.map((p) => (
                <div key={p.cle}>
                  <dt className="sf-caption uppercase text-white/80"><T k={`pollution.${p.cle}` as "pollution.dechets"} /></dt>
                  <dd className="sf-h2">{signale[p.cle as keyof typeof signale] ?? 0}</dd>
                </div>
              ))}
            </dl>
          )}
          <p className="sf-micro mt-s3 text-white/80"><T k="spot.surLes" v={{ n: s.sessions_comptees ?? s.dernieres_sessions.length }} /></p>
        </div>
      </section>

      <section aria-labelledby="dernieres" className="bg-mist py-s6">
        <div className="sf-container">
          <h2 id="dernieres" className="sf-h2 mb-s4"><T k="spot.dernieres" /></h2>
          <Suspense fallback={<DernieresSessionsSquelette />}>
            <DernieresSessions spot={s.id} avecSpot={false} />
          </Suspense>
        </div>
      </section>
    </>
  );
}
