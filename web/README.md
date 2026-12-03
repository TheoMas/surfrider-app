# web : front Next.js de l'appli Surfrider

Next.js 16 (App Router, Cache Components), React 19, Tailwind 4. Le front ne porte que l'interface :
toutes les données viennent de DocAgent (`/api/fiches`, `/api/ia`), voir [docagent/README.md](../docagent/README.md).

## Démarrer en local

```bash
cd docagent && PORT=3001 npm start          # API (mode sans IA si on n'est pas sur le tailnet)
cd web && cp .env.example .env.local && npm run dev   # http://localhost:3000
```

## Pages

| Page | Contenu |
|---|---|
| `/` | accroche, spot le plus proche (géolocalisation), spots et houle du moment |
| `/session/nouvelle` | récit libre → fiche (IA de DocAgent, ou heuristiques dans le téléphone sans réseau), relances, fiche en puces, aperçu et confirmation, envoi ou mise en file |
| `/sessions`, `/sessions/[id]` | mes sessions (identifiant d'appareil) et fiches en attente ; fiche détaillée, déclaration de symptômes avec consentement |
| `/spots`, `/spots/[id]` | carte MapLibre (fonds OpenStreetMap) et tableau ; conditions, qualité officielle, pollution signalée, dernières sessions |
| `/admin` | tableau de bord Surfrider derrière le jeton admin : chiffres clés, graphiques SVG, filtres, export CSV, rapport (`/api/ia/rapport`, piste IA) |
| `/methode` | données collectées, santé, durée, IA, sources, limites, mesures de frugalité |
| `/~offline` | repli du service worker quand une page n'est pas en cache |

## Hors ligne (PWA)

- **Service worker** (Serwist, mode configurateur) : construit après `next build` par `serwist build serwist.config.mjs` dans `public/sw.js`. Il précache les pages et l'enveloppe (≈ 1 Mo, MapLibre exclu), garde les spots en « réseau d'abord », ne met jamais en cache `/api/ia` ni l'export.
- **Fiche sans réseau** : `lib/hors-ligne.ts` réutilise `docagent/src/surf-heuristiques.js` (module pur) ; les spots sont gardés dans le navigateur (`lib/spots-locaux.ts`).
- **File d'envoi** : `lib/file-envoi.ts` (Dexie, IndexedDB). Une fiche part au retour du réseau, au lancement, ou sur « Réessayer » ; sans doublon grâce au `client_uuid`. Une panne du serveur (502/503/504) met aussi la fiche en file.
- **Indicateur** : « Hors ligne · 2 fiches en attente » en haut de page.

## Organisation

| Fichier | Rôle |
|---|---|
| `lib/api/serveur.ts` | lectures du rendu serveur : `http://docagent:3000`, signées par `X-Surf-Interne` (exemptées des limites par IP, GET seulement) |
| `lib/api/navigateur.ts` | appels du navigateur (même origine via NPM) : lectures, création de fiche, symptômes, remplissage par IA, export admin |
| `lib/api/types.ts` | contrat de l'API (sérialiseur public de DocAgent : jamais `appareil_id` ni `client_uuid`) |
| `lib/appareil.ts` | identifiant anonyme de l'appareil (« mes sessions »), stocké dans le navigateur |
| `instrumentation-node.ts` | lit le secret `surf_internal_token` ; refuse de démarrer en production s'il manque |
| `app/globals.css` | tokens et classes `sf-*` du design system Surfrider Foundation Europe |

Règles : le navigateur fait toutes les écritures (jamais de server action qui crée une fiche) ; les lectures
du rendu serveur se font à chaque requête dans un `<Suspense>` (jamais pendant le build).

## Container

Construit depuis la racine du dépôt : `context: app`, `dockerfile: web/Containerfile`. Sortie standalone,
lancée par `node web/server.js` sur le port 3000.
