"use client";
// Refus de l'API : limite atteinte (429) ou modèles occupés (503) avec compte à rebours du Retry-After,
// session expirée (401) ou rôle insuffisant (403) avec lien de connexion, autre refus (413, 415…).
import Link from "next/link";
import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { delai } from "@/lib/documents/format";

export type Refus = { status: number; message: string; jusqua: number | null };

export const RETOUR_CONNEXION = "/connexion?retour=/admin/documents";

/** Secondes restantes avant la fin du blocage (0 si libre), mises à jour chaque seconde. */
export function useAttente(jusqua: number | null) {
  const [reste, setReste] = useState(0);
  useEffect(() => {
    if (!jusqua) return;
    const tic = () => setReste(Math.max(0, Math.ceil((jusqua - Date.now()) / 1000)));
    const premier = setTimeout(tic, 0);
    const id = setInterval(tic, 1000);
    return () => { clearTimeout(premier); clearInterval(id); };
  }, [jusqua]);
  return jusqua ? reste : 0;
}

export function AlerteRefus({ refus, reste }: { refus: Refus; reste: number }) {
  const t = useT();
  const { status, message } = refus;

  if (status === 401 || status === 403) {
    return (
      <div role="alert" className="space-y-s2 rounded-btn border-l-4 border-erreur bg-surface p-s3">
        <p className="font-bold text-erreur">{t(status === 401 ? "documents.refus.401" : "documents.refus.403")}</p>
        <Link href={RETOUR_CONNEXION} className="sf-btn sf-btn--ghost">
          {t(status === 401 ? "documents.refus.connexion" : "documents.refus.autreCompte")}
        </Link>
      </div>
    );
  }

  const titre = status === 429 ? t("documents.refus.429") : status === 503 ? t("documents.refus.503") : t("documents.refus.autre");
  const detail = status === 0 ? t("documents.refus.reseau") : message || t("documents.refus.statut", { status });
  return (
    <div role="alert" className="rounded-btn border-l-4 border-erreur bg-surface p-s3">
      <p className="font-bold text-erreur">{t("documents.refus.ligne", { titre, detail })}</p>
      {refus.jusqua && (
        <p className="sf-small mt-1 tabular-nums">
          {reste > 0 ? t("documents.refus.attente", { delai: delai(reste) }) : t("documents.refus.pret")}
        </p>
      )}
    </div>
  );
}
