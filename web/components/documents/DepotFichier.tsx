"use client";
// Dépôt d'un fichier (.txt .md .pdf .docx, 10 Mo) : glisser-déposer ou bouton (clavier). Le fichier est
// contrôlé ici (format, taille) ; l'analyse part aussitôt, côté page.
import { useRef, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { ACCEPT, FORMATS, TAILLE_MAX } from "@/lib/documents/flux";

export type MessageDepot = { texte: string; erreur: boolean } | null;

export function DepotFichier({ desactive, message, surFichier, surErreur }: {
  desactive: boolean;
  message: MessageDepot;
  surFichier: (f: File) => void;
  surErreur: (texte: string) => void;
}) {
  const t = useT();
  const entree = useRef<HTMLInputElement>(null);
  const [survol, setSurvol] = useState(false);

  function prendre(f: File | undefined) {
    if (!f || desactive) return;
    if (!FORMATS.test(f.name)) return surErreur(t("documents.depot.formatRefuse"));
    if (f.size > TAILLE_MAX) return surErreur(t("documents.depot.tropLourd"));
    surFichier(f);
  }

  return (
    <div
      onDragEnter={(e) => { e.preventDefault(); setSurvol(true); }}
      onDragOver={(e) => { e.preventDefault(); setSurvol(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSurvol(false); }}
      onDrop={(e) => { e.preventDefault(); setSurvol(false); prendre(e.dataTransfer.files[0]); }}
      data-survol={survol || undefined}
      className="relative grid min-h-64 place-items-center content-center gap-s3 rounded-t-[500px] rounded-b-btn border-2 border-dashed border-bordure bg-surface px-s3 pb-s4 pt-s6 text-center transition-colors duration-200 data-[survol]:border-solid data-[survol]:border-blue data-[survol]:bg-fond lg:min-h-80"
    >
      <h3 className="sf-h3">{t("documents.depot.titre")}</h3>
      <p>{t("documents.depot.glisser")}</p>
      <button type="button" className="sf-btn sf-btn--ghost" disabled={desactive} onClick={() => entree.current?.click()}>
        {t("documents.depot.choisir")}
      </button>
      <input
        ref={entree} type="file" accept={ACCEPT} tabIndex={-1} aria-hidden
        className="pointer-events-none absolute h-px w-px opacity-0"
        onChange={(e) => { prendre(e.target.files?.[0]); e.target.value = ""; }}
      />
      <p className="sf-small text-texte-doux">
        {t("documents.depot.formats")}<br />{t("documents.depot.memoire")}
      </p>
      <p role="status" aria-live="polite" className={`min-h-[1.6em] font-bold ${message?.erreur ? "text-erreur" : ""}`}>
        {message?.texte}
      </p>
    </div>
  );
}
