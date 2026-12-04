import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SectionSymptomes } from "@/components/sessions/FormSymptomes";
import { BadgeStatut } from "@/components/sessions/CarteSession";
import { ConditionsSpot } from "@/components/ConditionsSpot";
import * as serveur from "@/lib/api/serveur";
import { dateCourte, dateLongue, DISCIPLINES, duree, heureParis, libelle, POLLUTIONS, PRODUITS } from "@/lib/format";

export async function generateMetadata({ params }: PageProps<"/sessions/[id]">): Promise<Metadata> {
  const { id } = await params;
  const s = await serveur.enteteSession(id).catch(() => null);
  return s
    ? { title: `Fiche du ${dateCourte(s.date)}`, description: `Session à ${s.spot} le ${dateLongue(s.date)} : durée, fréquentation, pollution observée.` }
    : { title: "Fiche de session" };
}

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
  if (s === undefined) return <p role="alert" className="sf-small font-bold">Fiche momentanément indisponible. Réessayez dans quelques instants.</p>;
  if (!s) notFound();
  const pollution = POLLUTIONS.filter((p) => s.pollution?.[p.cle as keyof typeof s.pollution] === true).map((p) => p.libelle);
  const f = s.frequentation ?? {};
  const maree = s.conditions?.maree;
  const lignes: Array<[string, string]> = [
    ["Date", dateLongue(s.date)],
    ["Horaires", [s.heure_debut, s.heure_fin].filter(Boolean).join(" à ") || "—"],
    ["Durée", duree(s.duree_min)],
    ["Discipline", libelle(DISCIPLINES, s.discipline)],
    ["Pratiquants", f.pratiquants != null ? String(f.pratiquants) : "—"],
    ["Baigneurs", f.baigneurs != null ? String(f.baigneurs) : "—"],
    ["Bateaux", [f.bateaux_peche && `${f.bateaux_peche} de pêche`, f.bateaux_loisir && `${f.bateaux_loisir} de loisir`, f.bateaux_voile && `${f.bateaux_voile} à voile`].filter(Boolean).join(", ") || "—"],
    ["Produits", s.produits?.map((p) => PRODUITS[p] ?? p).join(", ") || "—"],
  ];
  if (maree && (maree.pleine_mer || maree.basse_mer))
    lignes.push(["Marée (indicative)", `pleine mer ${maree.pleine_mer ? heureMaree(maree.pleine_mer) : "—"}, basse mer ${maree.basse_mer ? heureMaree(maree.basse_mer) : "—"}`]);
  return (
    <article className="space-y-s5">
      <header className="space-y-s2">
        <p className="sf-caption uppercase text-accent">Fiche de session</p>
        <h1 className="sf-h1">{s.spot_nom ?? s.spot_id}</h1>
        <p className="sf-small text-texte-doux">
          <Link href={`/spots/${s.spot_id}`}>{s.ville ?? "Voir le spot"}</Link>
          {s.pseudo && ` · par ${s.pseudo}`}
        </p>
        <BadgeStatut s={s} />
      </header>

      <section aria-labelledby="pollution" className={`rounded-btn p-s3 ${pollution.length || s.pollution?.autre ? "bg-navy text-white" : "bg-mist"}`}>
        <h2 id="pollution" className="sf-h3 mb-s2">Pollution observée</h2>
        <p>{pollution.length ? pollution.join(" · ") : s.pollution?.autre ? "" : "Rien de signalé."}</p>
        {s.pollution?.dechets_description && <p className="sf-small mt-1">Déchets : {s.pollution.dechets_description}</p>}
        {s.pollution?.autre && <p className="sf-small mt-1">Autre : {s.pollution.autre}</p>}
      </section>

      <dl className="grid gap-s3 sm:grid-cols-2">
        {lignes.map(([nom, valeur]) => (
          <div key={nom} className="border-b border-bordure pb-s2">
            <dt className="sf-caption uppercase text-texte-doux">{nom}</dt>
            <dd>{valeur}</dd>
          </div>
        ))}
      </dl>

      {s.commentaire && <blockquote className="border-l-4 border-sky pl-s3 sf-texte">{s.commentaire}</blockquote>}

      {s.conditions && (
        <section aria-labelledby="conditions" className="space-y-s2">
          <h2 id="conditions" className="sf-h3">Conditions à l&apos;enregistrement</h2>
          <ConditionsSpot conditions={s.conditions} detail />
        </section>
      )}

      {s.source !== "demo" && <SectionSymptomes sessionId={s.id} />}
    </article>
  );
}

/** Marée : « 14:32 » (heure seule) ou horodatage ISO → heure de Paris. */
const heureMaree = (v: string) => (/^\d{1,2}:\d{2}$/.test(v) ? v : heureParis(v));
