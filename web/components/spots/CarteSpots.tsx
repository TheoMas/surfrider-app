"use client";
// Carte des spots (MapLibre, fond OpenStreetMap). Chargée seulement dans le navigateur et seulement
// quand elle est affichée : la bibliothèque (lourde) ne pèse pas sur les autres pages.
import { useEffect, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Spot } from "@/lib/api/types";
import { T } from "@/components/i18n/T";
import { useT } from "@/lib/i18n/client";

export function CarteSpots({ spots }: { spots: Spot[] }) {
  const conteneur = useRef<HTMLDivElement>(null);
  const [erreur, setErreur] = useState(false);
  const t = useT();

  useEffect(() => {
    if (!conteneur.current || !spots.length) return;
    let carte: import("maplibre-gl").Map | undefined;
    let annule = false;
    import("maplibre-gl")
      .then((maplibregl) => {
        if (annule || !conteneur.current) return;
        const c = new maplibregl.Map({
          container: conteneur.current,
          style: {
            version: 8,
            sources: {
              osm: {
                type: "raster",
                tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
                tileSize: 256,
                maxzoom: 19,
                attribution: '© <a href="https://www.openstreetmap.org/copyright">contributeurs OpenStreetMap</a>',
              },
            },
            layers: [{ id: "osm", type: "raster", source: "osm" }],
          },
          bounds: [
            [Math.min(...spots.map((s) => s.lon)) - 0.15, Math.min(...spots.map((s) => s.lat)) - 0.1],
            [Math.max(...spots.map((s) => s.lon)) + 0.15, Math.max(...spots.map((s) => s.lat)) + 0.1],
          ],
          cooperativeGestures: true, // un doigt fait défiler la page, deux doigts déplacent la carte
        });
        carte = c;
        c.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
        for (const s of spots) {
          const point = document.createElement("a");
          point.href = `/spots/${s.id}`;
          point.className = "block size-4 rounded-full border-2 border-white bg-[var(--sf-blue)] hover:bg-[var(--sf-coral)] focus-visible:bg-[var(--sf-coral)]";
          point.setAttribute("aria-label", `${s.nom}, ${s.ville}`);
          point.title = `${s.nom} · ${s.ville}`;
          new maplibregl.Marker({ element: point }).setLngLat([s.lon, s.lat]).addTo(c);
        }
      })
      .catch(() => setErreur(true));
    return () => {
      annule = true;
      carte?.remove();
    };
  }, [spots]);

  if (erreur) return <p className="sf-small"><T k="spots.carteIndispo" /></p>;
  return <div ref={conteneur} className="sf-arch h-[420px] w-full overflow-hidden bg-badge sm:h-[520px]" role="region" aria-label={t("spots.carteAria")} />;
}
