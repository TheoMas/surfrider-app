"use client";
// Bas de la fiche /sessions/[id], pour son seul propriétaire : connecté, une fiche de son historique ;
// sans compte, une fiche envoyée depuis cet appareil. Il y voit ses symptômes déclarés (jamais publics),
// peut en déclarer, et peut supprimer la fiche (DELETE /api/fiches/sessions/:id, avec confirmation).
// Pour tous les autres, rien ne s'affiche.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api/navigateur";
import { compteApi, useCompte } from "@/lib/api/compte";
import type { SymptomesFiche } from "@/lib/api/types";
import { identifiantAppareil } from "@/lib/appareil";
import { T } from "@/components/i18n/T";
import { Confirmation, DANGER, Retour } from "@/components/compte/Champs";
import { FormSymptomes } from "./FormSymptomes";
import { lireSymptomes, SymptomesDeclares } from "./Symptomes";

type Proprio = { mienne: false } | { mienne: true; symptomes?: SymptomesFiche };

export function ActionsProprietaire({ sessionId, demo }: { sessionId: string; demo: boolean }) {
  const { compte, charge } = useCompte();
  const [proprio, setProprio] = useState<Proprio | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!charge) return;
    let actif = true;
    const verifier = compte
      ? compteApi.historique().then((h): Proprio => {
          const f = h.fiches.find((x) => x.id === sessionId);
          return f ? { mienne: true, symptomes: f.symptomes } : { mienne: false };
        })
      : api.mesSessions(identifiantAppareil()).then((r): Proprio => ({ mienne: r.some((s) => s.id === sessionId) }));
    verifier.then((p) => actif && setProprio(p)).catch(() => actif && setProprio({ mienne: false }));
    return () => { actif = false; };
  }, [charge, compte, sessionId, version]);

  if (!proprio?.mienne) return null;
  const dejaDeclares = lireSymptomes(proprio.symptomes);
  const aDesSymptomes = dejaDeclares.cles.length > 0 || !!dejaDeclares.autre;
  return (
    <>
      {!demo && (
        <section aria-labelledby="symptomes" className="space-y-s3 border-t border-bordure pt-s5">
          <h2 id="symptomes" className="sf-h3"><T k="sympt.titre" /></h2>
          {aDesSymptomes ? (
            <SymptomesDeclares symptomes={proprio.symptomes} className="sf-small" />
          ) : (
            <>
              <p className="sf-small text-texte-doux"><T k="sympt.intro" /></p>
              {/* Connecté : l'historique renverra les symptômes, on les affiche à la place du formulaire. */}
              <FormSymptomes sessionId={sessionId} onDeclare={compte ? () => setVersion((v) => v + 1) : undefined} />
            </>
          )}
        </section>
      )}
      <SupprimerFiche sessionId={sessionId} />
    </>
  );
}

function SupprimerFiche({ sessionId }: { sessionId: string }) {
  const router = useRouter();
  const [ouverte, setOuverte] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function supprimer() {
    setEnvoi(true);
    setErreur(null);
    try {
      await api.supprimerSession(sessionId, identifiantAppareil());
      router.replace("/sessions");
      router.refresh();
    } catch (e) {
      setErreur((e as Error).message);
      setOuverte(false);
      setEnvoi(false);
    }
  }

  return (
    <section aria-labelledby="supprimer-fiche" className="space-y-s2 border-t border-bordure pt-s5">
      <h2 id="supprimer-fiche" className="sr-only"><T k="historique.supprimerFiche" /></h2>
      <button type="button" className={DANGER} onClick={() => setOuverte(true)}><T k="historique.supprimerFiche" /></button>
      <Retour message={erreur ? { ok: false, texte: erreur } : null} />
      <Confirmation ouverte={ouverte} destructif occupe={envoi} titre={<T k="historique.supprimerFiche" />}
        texte={<T k="historique.confirmerSuppression" />} confirmer={<T k="historique.supprimer" />}
        onConfirmer={supprimer} onAnnuler={() => setOuverte(false)} />
    </section>
  );
}
