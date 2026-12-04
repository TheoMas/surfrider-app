// Graphiques du tableau de bord, en SVG dessiné à la main (aucune bibliothèque : frugalité).
// Couleurs du design system : bleu pour la mesure, marine pour le texte, corail jamais en surface.
// Les couleurs des séries passent par les rôles (texte, avertissement) : visibles en thème clair comme sombre.
"use client";
import { useT } from "@/lib/i18n/client";

/** Barres verticales : une valeur par période (ex. heures dans l'eau par mois). */
export function BarresVerticales({ donnees, unite, titre }: { donnees: Array<{ etiquette: string; valeur: number }>; unite: string; titre: string }) {
  const max = Math.max(1, ...donnees.map((d) => d.valeur));
  const L = 640, H = 220, marge = 28, bas = 36;
  const largeur = (L - marge) / Math.max(1, donnees.length);
  return (
    <figure>
      <svg viewBox={`0 0 ${L} ${H}`} className="h-auto w-full" role="img" aria-label={`${titre} : ${donnees.map((d) => `${d.etiquette} ${d.valeur} ${unite}`).join(", ")}`}>
        <line x1={marge} x2={L} y1={H - bas} y2={H - bas} stroke="var(--sf-border)" />
        {donnees.map((d, i) => {
          const h = ((H - bas - 20) * d.valeur) / max;
          const x = marge + i * largeur + largeur * 0.15;
          return (
            <g key={d.etiquette}>
              <rect x={x} y={H - bas - h} width={largeur * 0.7} height={h} fill="var(--sf-blue)" rx={2} />
              <text x={x + largeur * 0.35} y={H - bas - h - 6} textAnchor="middle" fontSize="13" fontWeight="700" fill="var(--sf-text)">{d.valeur}</text>
              <text x={x + largeur * 0.35} y={H - bas + 18} textAnchor="middle" fontSize="12" fill="var(--sf-text)">{d.etiquette}</text>
            </g>
          );
        })}
      </svg>
      <figcaption className="sf-micro text-texte-doux">{titre} ({unite})</figcaption>
    </figure>
  );
}

/** Barres horizontales empilées : par spot, les signalements de chaque type de pollution. */
export function PollutionParSpot({ lignes }: { lignes: Array<{ nom: string; dechets: number; eau_trouble: number; odeur: number; mousse_ou_irisation: number }> }) {
  const t = useT();
  const types = [
    ["dechets", t("pollution.dechets"), "var(--sf-text)"],
    ["eau_trouble", t("pollution.eau_trouble"), "var(--sf-blue)"],
    ["odeur", t("pollution.odeur"), "var(--sf-sky)"],
    ["mousse_ou_irisation", t("pollution.mousse_ou_irisation"), "var(--sf-warn)"],
  ] as const;
  const max = Math.max(1, ...lignes.map((l) => types.reduce((t, [k]) => t + l[k], 0)));
  if (!lignes.length) return <p className="sf-small">{t("admin.tdb.aucunePollution")}</p>;
  return (
    <figure className="space-y-s2">
      <ul className="flex flex-wrap gap-s3 sf-micro" aria-hidden>
        {types.map(([, l, c]) => <li key={l} className="flex items-center gap-1"><span className="inline-block size-3 rounded-sm" style={{ background: c }} />{l}</li>)}
      </ul>
      <ul className="space-y-s2">
        {lignes.map((l) => {
          const total = types.reduce((t, [k]) => t + l[k], 0);
          return (
            <li key={l.nom} className="grid grid-cols-[minmax(0,9rem)_1fr_2rem] items-center gap-s2 sf-small"
              aria-label={`${l.nom} : ${types.map(([k, n]) => `${n} ${l[k]}`).join(", ")}`}>
              <span className="truncate">{l.nom}</span>
              <span className="flex h-4 overflow-hidden rounded-sm bg-mist" aria-hidden>
                {types.map(([k, n, c]) => l[k] > 0 && <span key={n} style={{ width: `${(100 * l[k]) / max}%`, background: c }} />)}
              </span>
              <span className="text-right font-bold">{total}</span>
            </li>
          );
        })}
      </ul>
      <figcaption className="sf-micro text-texte-doux">{t("admin.tdb.legendePollution")}</figcaption>
    </figure>
  );
}
