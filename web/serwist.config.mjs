// @ts-check
// Service worker construit APRÈS `next build` (mode configurateur de Serwist) : il précache les pages
// prérendues et sort dans public/sw.js, copié tel quel dans l'image (aucune compilation à l'exécution).
import { spawnSync } from "node:child_process";
import { serwist } from "@serwist/next/config";

// Révision de la page hors ligne : le commit si git est là, sinon une valeur neuve (build en container).
const revision = spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf-8" }).stdout?.trim() || crypto.randomUUID();

export default serwist({
  swSrc: "app/sw.ts",
  swDest: "public/sw.js",
  additionalPrecacheEntries: [{ url: "/~offline", revision }],
  // Frugalité : pas de précache au-delà de 500 Ko. MapLibre (~1,1 Mo) n'est chargé qu'à l'ouverture de la
  // carte, qui ne marche pas hors ligne de toute façon (fonds OpenStreetMap).
  maximumFileSizeToCacheInBytes: 500_000,
});
