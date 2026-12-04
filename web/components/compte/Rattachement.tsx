"use client";
// Après connexion ou inscription : des fiches envoyées depuis cet appareil sans compte ? On propose de les
// ajouter à l'historique (POST /api/compte/rattacher, en-tête X-Appareil). Rien n'est fait sans accord.
import { useEffect, useRef, useState } from "react";
import { compteApi } from "@/lib/api/compte";
import { identifiantAppareil } from "@/lib/appareil";
import { T } from "@/components/i18n/T";
import { useT } from "@/lib/i18n/client";
import { Retour } from "./Champs";

/** Nombre de fiches de cet appareil sans compte (0 si l'API ne répond pas : on ne bloque jamais la suite). */
export async function fichesRattachables(): Promise<number> {
  try {
    return (await compteApi.rattachables(identifiantAppareil())).nombre ?? 0;
  } catch {
    return 0;
  }
}

export function PropositionRattachement({ nombre, onFini }: { nombre: number; onFini: () => void }) {
  const [etat, setEtat] = useState<"question" | "envoi" | { erreur: string }>("question");
  const titre = useRef<HTMLHeadingElement>(null);
  const t = useT();
  useEffect(() => titre.current?.focus(), []);

  async function ajouter() {
    setEtat("envoi");
    try {
      await compteApi.rattacher(identifiantAppareil());
      onFini();
    } catch (e) {
      setEtat({ erreur: (e as Error).message });
    }
  }

  return (
    <section aria-labelledby="rattacher-titre" className="space-y-s3 rounded-btn bg-mist p-s4">
      <h2 id="rattacher-titre" ref={titre} tabIndex={-1} className="sf-h3 focus:outline-none">
        <T k={nombre > 1 ? "compte.rattacher.questionN" : "compte.rattacher.question1"} v={{ n: nombre }} />
      </h2>
      <p className="sf-small text-texte-doux"><T k="compte.rattacher.aide" /></p>
      <Retour message={typeof etat === "object" ? { ok: false, texte: etat.erreur } : null} />
      <div className="flex flex-wrap gap-s2">
        <button type="button" className="sf-btn" onClick={ajouter} disabled={etat === "envoi"}>
          {etat === "envoi" ? t("compte.rattacher.envoi") : t("compte.rattacher.oui")}
        </button>
        <button type="button" className="sf-btn sf-btn--ghost" onClick={onFini} disabled={etat === "envoi"}>
          <T k="compte.rattacher.non" />
        </button>
      </div>
    </section>
  );
}
