/// <reference lib="esnext" />
/// <reference lib="webworker" />
// Service worker (Serwist) : l'appli s'ouvre et se remplit sans réseau, sur la plage.
//   - enveloppe de l'appli et pages déjà visitées en cache ;
//   - spots et dernières conditions : réseau d'abord, cache si le réseau manque ;
//   - jamais en cache : l'export admin (données de santé) et tout ce qui passe par l'IA.
// Les fiches remplies hors ligne ne passent pas par ici : elles attendent dans IndexedDB (lib/file-envoi.ts).
import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { ExpirationPlugin, NetworkFirst, NetworkOnly, Serwist } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}
declare const self: ServiceWorkerGlobalScope;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    {
      matcher: ({ url, sameOrigin }) => sameOrigin && (url.pathname.startsWith("/api/ia/") || url.pathname === "/api/fiches/export.csv"),
      handler: new NetworkOnly(),
    },
    {
      matcher: ({ url, sameOrigin, request }) => sameOrigin && request.method === "GET" && url.pathname.startsWith("/api/fiches/spots"),
      handler: new NetworkFirst({
        cacheName: "surf-spots",
        networkTimeoutSeconds: 4,
        plugins: [new ExpirationPlugin({ maxEntries: 64, maxAgeSeconds: 7 * 24 * 3600 })],
      }),
    },
    ...defaultCache,
  ],
  fallbacks: {
    entries: [{ url: "/~offline", matcher: ({ request }) => request.destination === "document" }],
  },
});

serwist.addEventListeners();
