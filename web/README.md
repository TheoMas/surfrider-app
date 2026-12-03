# web : front Next.js de l'appli Surfrider

Next.js 16 (App Router, Cache Components), React 19, Tailwind 4. Le front ne porte que l'interface :
toutes les données viennent de DocAgent (`/api/fiches`, `/api/ia`), voir [docagent/README.md](../docagent/README.md).

## Démarrer en local

```bash
cd docagent && PORT=3001 npm start          # API (mode sans IA si on n'est pas sur le tailnet)
cd web && cp .env.example .env.local && npm run dev   # http://localhost:3000
```

## Organisation

| Fichier | Rôle |
|---|---|
| `lib/api/serveur.ts` | lectures du rendu serveur : `http://docagent:3000`, signées par `X-Surf-Interne` (exemptées des limites par IP, GET seulement) |
| `lib/api/navigateur.ts` | appels du navigateur (même origine via NPM) : lectures, création de fiche, symptômes, remplissage par IA, export admin |
| `lib/api/types.ts` | contrat de l'API (sérialiseur public de DocAgent : jamais `appareil_id` ni `client_uuid`) |
| `lib/appareil.ts` | identifiant anonyme de l'appareil (« mes sessions »), stocké dans le navigateur |
| `instrumentation-node.ts` | lit le secret `surf_internal_token` ; refuse de démarrer en production s'il manque |
| `app/globals.css` | tokens du design system (valeurs provisoires tant que le design system Surfrider n'est pas intégré) |

Règles : le navigateur fait toutes les écritures (jamais de server action qui crée une fiche) ; les lectures
du rendu serveur se font à chaque requête dans un `<Suspense>` (jamais pendant le build).

## Container

Construit depuis la racine du dépôt : `context: app`, `dockerfile: web/Containerfile`. Sortie standalone,
lancée par `node web/server.js` sur le port 3000.
