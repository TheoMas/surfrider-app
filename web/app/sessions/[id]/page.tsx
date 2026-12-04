import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionsProprietaire } from "@/components/sessions/ActionsProprietaire";
import { BadgeStatut } from "@/components/sessions/CarteSession";
import { ConditionsSpot } from "@/components/ConditionsSpot";
import * as serveur from "@/lib/api/serveur";
import { dateCourte, dateLongue, duree, heureParis, POLLUTIONS } from "@/lib/format";
import { Bi, T } from "@/components/i18n/T";
import { dateLongueEn, libelleL, texte, type Cle, type Langue } from "@/lib/i18n";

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
      <Suspense fallback={<p className="sf-small"><T k="fiche.chargement" /></p>}>
        <Fiche params={params} />
      </Suspense>
    </div>
  );
}

async function Fiche({ params }: { params: PageProps<"/sessions/[id]">["params"] }) {
  const { id } = await params;
  const s = await serveur.session(id).catch(() => undefined);
  if (s === undefined) return <p role="alert" className="sf-small font-bold"><T k="fiche.indispo" /></p>;
  if (!s) notFound();
  const pollutionCles = POLLUTIONS.filter((p) => s.pollution?.[p.cle as keyof typeof s.pollution] === true).map((p) => p.cle);
  const pollution = (l: Langue) => pollutionCles.map((k) => libelleL(l, "pollution", k)).join(" · ");
  const f = s.frequentation ?? {};
  const maree = s.conditions?.maree;
  const lignes: Array<[Cle, (l: Langue) => string]> = [
    ["fiche.date", (l) => (l === "en" ? dateLongueEn(s.date) : dateLongue(s.date))],
    ["fiche.horaires", (l) => [s.heure_debut, s.heure_fin].filter(Boolean).join(l === "en" ? " to " : " à ") || "—"],
    ["fiche.duree", () => duree(s.duree_min)],
    ["fiche.discipline", (l) => libelleL(l, "discipline", s.discipline)],
    ["fiche.pratiquants", () => (f.pratiquants != null ? String(f.pratiquants) : "—")],
    ["fiche.baigneurs", () => (f.baigneurs != null ? String(f.baigneurs) : "—")],
    ["fiche.bateaux", (l) => [f.bateaux_peche && texte(l, "fiche.peche", { n: f.bateaux_peche }), f.bateaux_loisir && texte(l, "fiche.loisir", { n: f.bateaux_loisir }), f.bateaux_voile && texte(l, "fiche.voile", { n: f.bateaux_voile })].filter(Boolean).join(", ") || "—"],
    ["fiche.produits", (l) => s.produits?.map((p) => libelleL(l, "produit", p)).join(", ") || "—"],
  ];
  if (maree && (maree.pleine_mer || maree.basse_mer)) {
    const v = { p: maree.pleine_mer ? heureMaree(maree.pleine_mer) : "—", b: maree.basse_mer ? heureMaree(maree.basse_mer) : "—" };
    lignes.push(["fiche.maree", (l) => texte(l, "fiche.mareeTexte", v)]);
  }
  return (
    <article className="space-y-s5">
      <header className="space-y-s2">
        <p className="sf-caption uppercase text-accent"><T k="fiche.surtitre" /></p>
        <h1 className="sf-h1">{s.spot_nom ?? s.spot_id}</h1>
        <p className="sf-small text-texte-doux">
          <Link href={`/spots/${s.spot_id}`}>{s.ville ?? <T k="fiche.voirSpot" />}</Link>
          {s.pseudo && <T k="fiche.par" v={{ p: s.pseudo }} />}
        </p>
        <BadgeStatut s={s} />
      </header>

      <section aria-labelledby="pollution" className={`rounded-btn p-s3 ${pollutionCles.length || s.pollution?.autre ? "bg-navy text-white" : "bg-mist"}`}>
        <h2 id="pollution" className="sf-h3 mb-s2"><T k="fiche.pollution" /></h2>
        <p>{pollutionCles.length ? <Bi fr={pollution("fr")} en={pollution("en")} /> : s.pollution?.autre ? "" : <T k="fiche.rien" />}</p>
        {s.pollution?.dechets_description && <p className="sf-small mt-1"><T k="fiche.dechets" /> {s.pollution.dechets_description}</p>}
        {s.pollution?.autre && <p className="sf-small mt-1"><T k="fiche.autre" /> {s.pollution.autre}</p>}
      </section>

      <dl className="grid gap-s3 sm:grid-cols-2">
        {lignes.map(([nom, valeur]) => (
          <div key={nom} className="border-b border-bordure pb-s2">
            <dt className="sf-caption uppercase text-texte-doux"><T k={nom} /></dt>
            <dd><Bi fr={valeur("fr")} en={valeur("en")} /></dd>
          </div>
        ))}
      </dl>

      {s.commentaire && <blockquote className="border-l-4 border-sky pl-s3 sf-texte">{s.commentaire}</blockquote>}

      {s.conditions && (
        <section aria-labelledby="conditions" className="space-y-s2">
          <h2 id="conditions" className="sf-h3"><T k="fiche.conditions" /></h2>
          <ConditionsSpot conditions={s.conditions} detail />
        </section>
      )}

      <ActionsProprietaire sessionId={s.id} demo={s.source === "demo"} />
    </article>
  );
}

/** Marée : « 14:32 » (heure seule) ou horodatage ISO → heure de Paris. */
const heureMaree = (v: string) => (/^\d{1,2}:\d{2}$/.test(v) ? v : heureParis(v));
