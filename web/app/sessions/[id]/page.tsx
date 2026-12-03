import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormSymptomes } from "@/components/sessions/FormSymptomes";
import { ConditionsSpot } from "@/components/ConditionsSpot";
import * as serveur from "@/lib/api/serveur";
import { dateLongue, DISCIPLINES, duree, POLLUTIONS, PRODUITS } from "@/lib/format";

export const metadata: Metadata = { title: "Fiche de session" };

export default function PageSession({ params }: PageProps<"/sessions/[id]">) {
  return (
    <div className="sf-container max-w-3xl py-s6">
      <Suspense fallback={<p className="sf-small">Chargement de la fiche…</p>}>
        <Fiche params={params} />
      </Suspense>
    </div>
  );
}

async function Fiche({ params }: { params: PageProps<"/sessions/[id]">["params"] }) {
  const { id } = await params;
  const s = await serveur.session(id).catch(() => undefined);
  if (s === undefined) return <p role="alert" className="sf-small font-bold">Fiche momentanément indisponible.</p>;
  if (!s) notFound();
  const pollution = Object.entries(POLLUTIONS).filter(([k]) => s.pollution?.[k as keyof typeof s.pollution] === true).map(([, l]) => l);
  const f = s.frequentation ?? {};
  const lignes: Array<[string, string]> = [
    ["Date", dateLongue(s.date)],
    ["Horaires", [s.heure_debut, s.heure_fin].filter(Boolean).join(" – ") || "—"],
    ["Durée", duree(s.duree_min)],
    ["Discipline", s.discipline ? DISCIPLINES[s.discipline] ?? s.discipline : "—"],
    ["Pratiquants", f.pratiquants != null ? String(f.pratiquants) : "—"],
    ["Baigneurs", f.baigneurs != null ? String(f.baigneurs) : "—"],
    ["Bateaux", [f.bateaux_peche && `${f.bateaux_peche} de pêche`, f.bateaux_loisir && `${f.bateaux_loisir} de loisir`, f.bateaux_voile && `${f.bateaux_voile} à voile`].filter(Boolean).join(", ") || "—"],
    ["Produits", s.produits?.map((p) => PRODUITS[p] ?? p).join(", ") || "—"],
  ];
  return (
    <article className="space-y-s5">
      <header className="space-y-s2">
        <p className="sf-caption uppercase text-blue">Fiche de session</p>
        <h1 className="sf-h1">{s.spot_nom ?? s.spot_id}</h1>
        <p className="sf-small text-navy/70">
          <Link href={`/spots/${s.spot_id}`}>{s.ville}</Link>
          {s.pseudo && ` · par ${s.pseudo}`}
          {s.statut === "non_verifiee" && " · non vérifiée (envoyée depuis un terminal)"}
        </p>
      </header>

      <section aria-labelledby="pollution" className={`rounded-btn p-s3 ${pollution.length ? "bg-navy text-white" : "bg-mist"}`}>
        <h2 id="pollution" className="sf-h3 mb-s2">Pollution observée</h2>
        <p>{pollution.length ? pollution.join(" · ") : "Rien de signalé."}</p>
        {s.pollution?.dechets_description && <p className="sf-small mt-1">Déchets : {s.pollution.dechets_description}</p>}
      </section>

      <dl className="grid gap-s3 sm:grid-cols-2">
        {lignes.map(([nom, valeur]) => (
          <div key={nom} className="border-b border-bordure pb-s2">
            <dt className="sf-caption uppercase text-navy/70">{nom}</dt>
            <dd>{valeur}</dd>
          </div>
        ))}
      </dl>

      {s.commentaire && <blockquote className="border-l-4 border-sky pl-s3 sf-texte">{s.commentaire}</blockquote>}

      {s.conditions && (
        <section aria-labelledby="conditions" className="space-y-s2">
          <h2 id="conditions" className="sf-h3">Conditions à l&apos;enregistrement</h2>
          <ConditionsSpot conditions={s.conditions} />
        </section>
      )}

      <section aria-labelledby="symptomes" className="space-y-s3 border-t border-bordure pt-s5">
        <h2 id="symptomes" className="sf-h3">Un souci de santé après la session ?</h2>
        <p className="sf-small text-navy/70">
          Otites, gastro-entérites et irritations de la peau sont les trois maladies les plus déclarées par les surfeurs.
          Les signaler aide Surfrider à relier qualité de l&apos;eau et santé.
        </p>
        <FormSymptomes sessionId={s.id} />
      </section>
    </article>
  );
}
