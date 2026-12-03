// Lit le jeton interne (podman secret surf_internal_token) et REFUSE de démarrer en production s'il
// manque : sans lui, le rendu serveur prendrait des 429 de DocAgent dès qu'il y a un peu de trafic.
import { existsSync, readFileSync } from "node:fs";

const FICHIER = "/run/secrets/surf_internal_token";

if (process.env.NEXT_PHASE !== "phase-production-build") {
  if (!process.env.SURF_INTERNAL_TOKEN && existsSync(FICHIER)) process.env.SURF_INTERNAL_TOKEN = readFileSync(FICHIER, "utf8").trim();
  if (process.env.NODE_ENV === "production" && !process.env.SURF_INTERNAL_TOKEN) {
    console.error("[surf] secret manquant : surf_internal_token. Démarrage refusé.");
    process.exit(1);
  }
}
