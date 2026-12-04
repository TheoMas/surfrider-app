import path from "node:path";
import type { NextConfig } from "next";

// Racine du monorepo : web/ importe api/src/surf/surf-heuristiques.js (fiche hors ligne, sans modèle).
const racine = path.join(__dirname, "..");

const nextConfig: NextConfig = {
  // Image du container : un server.js autonome (.next/standalone/web/server.js), sans node_modules complet.
  output: "standalone",
  outputFileTracingRoot: racine,
  // L'ancienne page /docagent (servie par l'API) est devenue /admin/documents : 308, anciens liens compris.
  async redirects() {
    return [
      { source: "/docagent", destination: "/admin/documents", permanent: true },
      { source: "/docagent/:chemin*", destination: "/admin/documents", permanent: true },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    root: racine,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// PWA : le service worker est construit après `next build` par `serwist build` (serwist.config.js).
export default nextConfig;
