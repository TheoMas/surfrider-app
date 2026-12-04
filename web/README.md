# web : le site de Surfrider App

Next.js 16 (App Router, Cache Components), React 19, Tailwind 4. Le site ne porte que l'interface et la
PWA : toutes les données viennent de l'API surf-api (`/api/fiches`, `/api/ia`). Présentation, architecture,
contrat d'API et démarrage : [README racine](../README.md) ; fonctionnement de l'API :
[api/README.md](../api/README.md).

## Démarrer en local

```bash
cd api && PORT=3001 npm start          # API (heuristiques sans IA si aucun modèle n'est joignable)
cd web && cp .env.example .env.local && npm run dev   # http://localhost:3000
```

## Pages

| Page | Contenu |
|---|---|
| `/` | accroche, spot le plus proche (géolocalisation), spots et houle du moment |
| `/session/nouvelle` | récit libre → fiche (IA de l'API, ou heuristiques dans le téléphone sans réseau), relances, fiche en puces, aperçu et confirmation, envoi ou mise en file |
| `/sessions`, `/sessions/[id]` | mes sessions (identifiant d'appareil) et fiches en attente ; fiche détaillée, déclaration de symptômes avec consentement |
| `/spots`, `/spots/[id]` | carte MapLibre (fonds OpenStreetMap) et tableau ; conditions, qualité officielle, pollution signalée, dernières sessions |
| `/verifier` | Info ou intox : coller un texte, score, critères, incertitude |
| `/assistant` | assistant documentaire : import de fichier, questions, modifications à valider, export |
| `/admin` | tableau de bord Surfrider derrière le jeton admin : chiffres clés, graphiques SVG, filtres, export CSV, rapport (`/api/ia/rapport`, piste IA) |
| `/methode` | données collectées, santé, durée, IA, sources, limites, mesures de frugalité |
| `/~offline` | repli du service worker quand une page n'est pas en cache |

## Hors ligne (PWA)

- **Service worker** (Serwist, mode configurateur) : construit après `next build` par `serwist build serwist.config.mjs` dans `public/sw.js`. Il précache les pages et l'enveloppe (≈ 1 Mo, MapLibre exclu), garde les spots en « réseau d'abord », ne met jamais en cache `/api/ia` ni l'export.
- **Fiche sans réseau** : `lib/hors-ligne.ts` réutilise `api/src/surf/surf-heuristiques.js` (module pur) ; les spots sont gardés dans le navigateur (`lib/spots-locaux.ts`).
- **File d'envoi** : `lib/file-envoi.ts` (Dexie, IndexedDB). Une fiche part au retour du réseau, au lancement, ou sur « Réessayer » ; sans doublon grâce au `client_uuid`. Une panne du serveur (502/503/504) met aussi la fiche en file.
- **Indicateur** : « Hors ligne · 2 fiches en attente » en haut de page.

## Organisation

| Fichier | Rôle |
|---|---|
| `lib/api/serveur.ts` | lectures du rendu serveur : `http://surf-api:3000` (`SURF_INTERNAL_URL`), signées par `X-Surf-Interne` (exemptées des limites par IP, GET seulement) |
| `lib/api/navigateur.ts` | appels du navigateur (même origine via NPM) : lectures, création de fiche, symptômes, remplissage par IA, export admin |
| `lib/api/types.ts` | contrat de l'API (sérialiseur public de l'API : jamais `appareil_id` ni `client_uuid`) |
| `lib/appareil.ts` | identifiant anonyme de l'appareil (« mes sessions »), stocké dans le navigateur |
| `instrumentation-node.ts` | lit le secret `surf_internal_token` ; refuse de démarrer en production s'il manque |
| `app/tokens.css`, `app/globals.css` | tokens `--sf-*` (source unique, thèmes clair et sombre ; copie servie par l'API sous `/docagent/tokens.css`) et classes `sf-*` |

Règles : le navigateur fait toutes les écritures (jamais de server action qui crée une fiche) ; les lectures
du rendu serveur se font à chaque requête dans un `<Suspense>` (jamais pendant le build).

## Container

Construit depuis la racine du dépôt : `context: app`, `dockerfile: web/Containerfile`. Sortie standalone,
lancée par `node web/server.js` sur le port 3000.
