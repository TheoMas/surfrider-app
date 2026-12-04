"use client";
// « Aussi dans un terminal » : la même vérification avec curl et un jeton personnel (Authorization: Bearer).
import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n/client";

const COMMANDE = 'curl -H "Authorization: Bearer $JETON" -F fichier=@rapport.pdf https://surfrider-app.nirox-server.com/verifier';

export function CommandeTerminal() {
  const t = useT();
  const [etat, setEtat] = useState<"repos" | "copie" | "echec">("repos");
  useEffect(() => {
    if (etat === "repos") return;
    const id = setTimeout(() => setEtat("repos"), 1600);
    return () => clearTimeout(id);
  }, [etat]);

  async function copier() {
    try {
      await navigator.clipboard.writeText(COMMANDE);
      setEtat("copie");
    } catch {
      setEtat("echec");
    }
  }

  return (
    <section aria-labelledby="titre-terminal" className="overflow-hidden pb-s6">
      <div className="ml-auto w-full max-w-[900px] rounded-tl-[80px] bg-blue py-s6 pl-s4 pr-s3 text-white [--sf-focus:var(--sf-white)] md:rounded-l-[1000px] md:pl-[clamp(40px,12vw,140px)] md:pr-s5 [:root[data-theme=dark]_&]:bg-navy [:root[data-theme=dark]_&]:[--sf-focus:var(--sf-sky)]">
        <h2 id="titre-terminal" className="sf-h2 mb-s3">{t("documents.terminal.titre")}</h2>
        <p className="mb-s3 max-w-[52ch]">{t("documents.terminal.texte")}</p>
        <div className="mb-s2 flex max-w-[640px] flex-col gap-s2 sm:flex-row sm:items-stretch">
          <code className="min-w-0 flex-1 rounded-btn bg-abyss/40 px-s3 py-3 font-mono text-sm [overflow-wrap:anywhere]">{COMMANDE}</code>
          <button type="button" onClick={copier} aria-label={t("documents.terminal.copierAria")}
            className="min-h-11 min-w-11 rounded-btn border-2 border-white/70 px-s3 font-bold transition-colors hover:bg-white/10">
            {etat === "copie" ? t("documents.terminal.copie") : etat === "echec" ? t("documents.terminal.selectionnez") : t("documents.terminal.copier")}
          </button>
          <span role="status" className="sr-only">{etat === "copie" ? t("documents.terminal.copie") : ""}</span>
        </div>
        <p>{t("documents.terminal.windows")}</p>
      </div>
    </section>
  );
}
