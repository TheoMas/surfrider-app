// @ts-check
// Service worker construit APRÈS `next build` (mode configurateur de Serwist) : il précache les pages
// prérendues et sort dans public/sw.js, copié tel quel dans l'image (aucune compilation à l'exécution).
import { serwist } from "@serwist/next/config";

export default serwist({
  swSrc: "app/sw.ts",
  swDest: "public/sw.js",
  // /~offline est prérendue : Serwist la précache déjà avec le hash de son contenu. L'ajouter en plus
  // (additionalPrecacheEntries) crée deux entrées en conflit et le service worker refuse de démarrer.
  // Frugalité : pas de précache au-delà de 500 Ko. MapLibre (~1,1 Mo) n'est chargé qu'à l'ouverture de la
  // carte, qui ne marche pas hors ligne de toute façon (fonds OpenStreetMap).
  maximumFileSizeToCacheInBytes: 500_000,
});
