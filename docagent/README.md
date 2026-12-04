# DocAgent — assistant documentaire multi-agents

Défi **DocAgent** (Quicky Prime), Nuit de l'Info 2026.

> 🔒 **100 % local.** Les modèles tournent sur les machines de l'équipe via Ollama : aucun document
> ne part vers un service cloud, pas de clé API, pas de coût par requête, et ça marche sans Internet.
> Chaque rapport indique où sont allées les données (« aucune », ou « réseau privé de l'équipe ») et les tokens consommés.
>
> **Une machine, deux modèles qui se vérifient** (choix issu du benchmark, voir plus bas) : tout passe par
> **terminator** (ASUS Ascent GX10, llama.cpp), la seule machine de l'équipe allumée en continu.
> - `gpt-oss-20b` (port 30000, ≈ 85 tok/s) : tout le travail de production ;
> - `gpt-oss-120b` (port 30012, ≈ 57 tok/s) : relecteur indépendant, il confirme ou écarte chaque alerte de
>   cohérence et donne un second avis sur la fiabilité.
>
> Le PC (RTX 5080) et le Mac peuvent être ajoutés en renfort dans `OLLAMA_URL` pendant une démo, mais le site
> n'en dépend pas. Le désaccord entre modèles est affiché comme une incertitude chiffrée. Analyse complète : ≈ 48 s.
>
> **Repli en cascade :** si une machine tombe, la suivante prend le relais ; si toutes tombent, heuristiques sans modèle.

Le même backend sert aussi les défis
**Info ou intox ?** (agent Fiabilité), **IA qu'à demander 🙋** (serveur MCP) et
**Copilote Responsable** (mode dégradé sans IA).

## Démarrer

```bash
npm install
ollama pull mistral-small3.2   # sur le Mac (≈ 15 Go) ; qwen3:14b sur le PC, voir plus bas
cp .env.example .env           # puis renseigner OLLAMA_URL (voir plus bas)
npm start                      # http://localhost:3000
```

- `npm run offline` : tout fonctionne même sans modèle (heuristiques)
- `npm test` : tests du pipeline (faux serveurs Ollama et llama.cpp, aucun modèle requis)
- `npm run doctor` : **diagnostic avant la démo** (chaque machine, vrai appel, vitesse, exercice de bascule)
- `npm run bench` : benchmark des modèles de `bench/models.json` sur le jeu de test `bench/cases.js`
- `npm run mcp` : serveur MCP en stdio

## Architecture

```
                PC (qwen3:14b)                        Mac (mistral-small3.2)
Texte ─► Analyste ─┬─► Correcteur ─► Synthèse
                   ├─► Cohérence ◄── RAG ──────────► relecture : confirme ou écarte chaque alerte
                   ├─► Structureur
                   └─► Fiabilité (avis 1) ─┬─────────► Fiabilité (avis 2, en parallèle)
                                           └─► moyenne + incertitude = demi-écart entre les avis
                         │
                         ▼
          Rapport ─► widget <doc-agent> · export Markdown / JSON · MCP · curl
```

| Fichier | Rôle |
|---|---|
| `src/llm.js` | Appel du modèle local (Ollama) avec sortie JSON contrainte par le schéma ; mesures de tokens ; coupe-circuit |
| `src/agents.js` | Les 6 agents, chacun avec une version IA et une version heuristique |
| `src/checks.js` | Vérifications par calcul : dates, jours de la semaine, montants, TVA, horaires |
| `src/orchestrator.js` | Enchaînement et parallélisme des agents, événements de progression |
| `src/rag.js` | Base de connaissances BM25 en mémoire, hors ligne |
| `src/export.js` | Export Markdown et JSON |
| `src/server.js` | API HTTP + flux SSE + fichiers statiques |
| `src/mcp.js` | Outils MCP : `analyser_document`, `corriger_texte`, `verifier_fiabilite`, `extraire_donnees`, `rechercher_base` |
| `public/docagent-widget.js` | Web component à intégrer dans le site principal |
| `knowledge/` | Documents de référence du projet principal (à remplacer) |

## Intégrer au projet principal

```html
<script type="module" src="http://localhost:3000/docagent-widget.js"></script>
<doc-agent target="#mon-champ"></doc-agent>
```

Le widget émet `docagent:done` (détail = rapport complet) et peut réécrire le champ ciblé avec le texte corrigé.

Depuis un terminal :

```bash
curl -s -H "Content-Type: text/plain" --data-binary @doc.txt "http://localhost:3000/api/ia/analyze?format=md"
```

## Brancher le MCP dans un client compatible (Claude Desktop, Cursor…)

```json
{ "mcpServers": { "docagent": { "command": "node", "args": ["/chemin/vers/docagent/src/mcp.js"] } } }
```

## Configuration

| Variable | Défaut | Effet |
|---|---|---|
| `OLLAMA_URL` | `http://localhost:11434` | Serveurs Ollama séparés par des virgules, au format `[nom=]url[=modèle]`. Le 1er est le principal, le 2e le relecteur |
| `DOCAGENT_ROUTES` | — | Changer la machine d'un agent, ex. `correcteur=mac,synthese=mac` (routes : analyste, structureur, coherence, fiabilite, correcteur, synthese, verification) |
| `DOCAGENT_MODEL` | `qwen3:14b` | Modèle utilisé quand une entrée de `OLLAMA_URL` n'en précise pas |
| `DOCAGENT_TIMEOUT_MS` | `180000` | Durée max d'un appel |
| `DOCAGENT_FIRST_TOKEN_MS` | `45000` | Machine figée : aucun token reçu après ce délai → bascule |
| `DOCAGENT_IDLE_MS` | `15000` | Flux coupé : plus rien reçu depuis ce délai → bascule |
| `DOCAGENT_PARALLEL` | `2` par machine | Appels simultanés max, ex. `pc=2,terminator=2,mac=1` |
| `DOCAGENT_QUEUE_MS` | `60000` | Attente max dans la file d'une machine avant de passer à la suivante |
| `DOCAGENT_HEALTH_MS` | `15000` | Période de la sonde de santé |
| `DOCAGENT_KEEP_ALIVE` | `6h` | Durée pendant laquelle Ollama garde le modèle en mémoire |
| `DOCAGENT_OFFLINE` | — | `1` = jamais d'appel au modèle |
| `PORT` | `3000` | Port HTTP |

Après avoir lancé Ollama ou installé le modèle pendant que le serveur tourne : `curl -X POST localhost:3000/api/ia/reset`.

## Utiliser le PC Windows (RTX 5080) comme serveur principal

Sur le PC :

1. Installer Ollama pour Windows.
2. Créer la variable d'environnement utilisateur `OLLAMA_HOST` = `0.0.0.0:11434`
   (et `OLLAMA_NUM_PARALLEL` = `2` pour traiter deux agents à la fois), puis quitter et relancer Ollama depuis la barre des tâches.
3. `ollama pull qwen3:14b` (environ 9 Go : tient dans les 16 Go de la carte avec un contexte de 16k).
4. Réseau : installer **Tailscale** sur le PC et sur le Mac (fonctionne même sur le wifi de l'événement, trafic chiffré).
   À défaut, même réseau local + règle de pare-feu entrante TCP 11434 limitée au profil « Privé ».
   ⚠️ Ollama n'a pas d'authentification : ne jamais exposer le port 11434 sur Internet.

Sur le Mac, dans `.env` :

```bash
OLLAMA_URL=pc=http://100.114.30.27:11434=qwen3:14b,mac=http://localhost:11434=mistral-small3.2
```

Vérifier depuis le Mac : `curl http://100.114.30.27:11434/api/tags`. Si le PC devient injoignable, DocAgent bascule
sur le Mac en quelques millisecondes et réessaie le PC 30 s plus tard.

La vérification croisée exige **deux modèles différents** : avec le même modèle sur les deux machines, on
gagne en vitesse mais pas en indépendance des avis (le rapport l'indique alors).

## Benchmark des modèles

`npm run bench` évalue chaque modèle sur un jeu de test aux **réponses connues** (`bench/cases.js`) : 4 documents
fictifs avec des erreurs placées exprès (contradictions, calculs faux, conflits avec la base de connaissances,
fautes), un document sans erreur (pour compter les fausses alertes), 6 textes fiables ou douteux, et 14 alertes
vraies ou fausses à faire trier par le relecteur. Résultats détaillés : [`bench/RESULTATS.md`](bench/RESULTATS.md).

Résultats du 03/12/2026 (une exécution par modèle : un écart de ±7 points est dans le bruit) :

| Rôle | 1er | Ensuite |
|---|---|---|
| Producteur | gpt-oss-20b (93) | qwen3:14b, phi4:14b, gemma3:12b (90) · qwen3:8b (82) · llama3.1:8b (79) · mistral-nemo:12b (75) |
| Relecteur | gpt-oss-20b (96) | qwen3:14b, gemma3:12b, mistral-small3.2 (92) · qwen3:8b, phi4, mistral-nemo (87) · llama3.1:8b (70) |

Enseignements :
- **gpt-oss-20b** est le meilleur relecteur ; en raisonnement « low » il est 3,4× plus rapide (123 s au lieu de 414 s) pour une perte faible.
- Le PC garde **qwen3:14b** comme producteur : même niveau que phi4 et gemma3, correction parfaite, et une famille différente du relecteur.
- **Aucun modèle ne voit que le 12 décembre 2026 n'est pas un mardi**, et plusieurs ratent « 3 × 200 € = 500 € ».
  D'où `src/checks.js` : jours de la semaine, multiplications, totaux, TVA/TTC, ordre des dates et des horaires sont
  **vérifiés par calcul** (badge 🧮, certains, donc pas soumis au relecteur). Effet mesuré sur qwen3:14b :
  cohérence 65 → 78, producteur 90 → 92 ; les 5 erreurs de calcul et de calendrier du jeu de test sont toutes trouvées.
- Le critère fiabilité est saturé (100 pour tous) : le jeu de test est trop facile sur ce point.

## Robustesse de l'infrastructure

Tout est couvert par `test/chaos.test.js` (faux serveurs Ollama et llama.cpp qu'on fait tomber exprès) :

| Panne | Ce qui se passe |
|---|---|
| Machine figée (connexion ouverte, aucune réponse) | Bascule après `DOCAGENT_FIRST_TOKEN_MS`, machine écartée |
| Flux coupé ou bloqué en pleine réponse | Bascule après `DOCAGENT_IDLE_MS` (streaming), machine écartée |
| Erreur HTTP 500 / machine éteinte | Bascule immédiate, machine écartée 10 à 20 s |
| Réponse mal formée (JSON invalide, tronquée) | Essai sur un autre modèle, puis 2e chance ; machine **non** écartée |
| Machine saine mais saturée | File d'attente par machine ; au-delà de `DOCAGENT_QUEUE_MS`, la requête part ailleurs |
| Relecteur indisponible | La vérification passe sur la machine suivante d'une **autre famille** de modèle |
| Toutes les machines en panne | Heuristiques et vérifications par calcul : l'analyse répond toujours, en temps borné |
| Machine qui revient | La sonde de santé (toutes les 15 s) la réintègre sans redémarrage |
| Modèle absent sur une machine | Détecté par la sonde, machine écartée 5 min avec la commande `ollama pull` à lancer |
| Client qui ferme la page | Les appels en cours sont coupés (GPU libéré), rien n'est relancé |
| Erreur imprévue dans le serveur | Journalisée, le serveur ne s'arrête pas |

`GET /api/ia/status` donne l'état en direct de chaque machine (joignable, latence, appels en cours, file, derniers événements).

## API

Deux préfixes : **`/api/fiches`** pour les données (SQLite, jamais de modèle d'IA, réponse immédiate même si terminator est éteint) et **`/api/ia`** pour tout ce qui passe par un modèle.

**`/api/fiches`** ([src/fiches.js](src/fiches.js), [src/db.js](src/db.js))

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| GET | `/api/fiches/spots?lat=&lon=` | spots, triés par distance si une position est donnée | public |
| GET | `/api/fiches/spots/:id` | un spot, ses conditions en cache, ses dernières sessions | public |
| GET | `/api/fiches/sessions?spot=&limit=` | dernières sessions | public |
| GET | `/api/fiches/sessions?appareil=<id>` | « mes sessions » | en-tête `X-Appareil` = l'id demandé |
| GET | `/api/fiches/sessions/:id` | une fiche | public |
| POST | `/api/fiches/sessions` | créer une fiche (zod strict), idempotente par `client_uuid` | public, `DOCAGENT_RATE_FICHES` |
| POST | `/api/fiches/sessions/:id/symptomes` | symptômes, `consentement: true` obligatoire | `X-Appareil` du créateur |
| GET | `/api/fiches/stats` | agrégats du tableau de bord | public |
| GET | `/api/fiches/export.csv` | export Surfrider, symptômes inclus (`?inclure=non_verifiees` pour tout) | jeton admin |

`appareil_id` et `client_uuid` ne sortent d'aucune réponse : un seul sérialiseur public (`ficheItemPublic`), partagé par le web, curl et le MCP.

**`/api/ia`** : `POST /analyze` (flux SSE ou `?format=md`), `POST /surf/session` (récit → brouillon de fiche + relances, n'enregistre rien), `GET /reports/:id/export`, `GET /status`, `GET /knowledge?q=`, `POST /reset` (jeton admin).

**Écrans curl** ([src/terminal.js](src/terminal.js), rendu dans [src/ecrans.js](src/ecrans.js)) : un client `curl/…` ou `Wget/…` reçoit du texte sur 80 colonnes, en couleurs ANSI et cadres de boîte (`?plain` : sans couleurs), hors de `/api` et `/mcp` (qui restent en JSON pour tout le monde).

| Écran | Contenu |
|---|---|
| `/` · `/aide` | accueil, commandes avec un exemple chacune, champs de `POST /sessions` |
| `/spots` · `/spots/<id>` | houle, vent, eau, marée (cache Open-Meteo, avec son heure), sessions, pollution signalée |
| `/sessions` · `/session/<id>` | 10 dernières sessions (badge « non vérifiée ») ; une fiche, sans symptômes (8 premiers caractères de l'id suffisent) |
| `/stats` | heures dans l'eau et signalements de pollution en barres |
| `/vague` | une vague animée en flux, moins de 3 s |
| `POST /sessions` | `curl …/sessions -d "spot=anglet-les-cavaliers&duree=90&eau=trouble&dechets=oui"` : fiche `non_verifiee`, source `curl`, aucun champ de santé, `DOCAGENT_RATE_FICHES` (même compteur que l'API) |

| `/verifier` | `curl -F fichier=@rapport.pdf …/verifier` : vérification IA d'un document (.txt .md .pdf .docx, 10 Mo), progression des agents puis verdict |

Toute autre route renvoie l'aide (404). `Vary: User-Agent` et `Cache-Control: no-store` sur toutes les réponses. Seule ligne autorisée au-delà de 80 colonnes : l'adresse web d'une fiche, seule sur sa ligne pour rester cliquable.

**Page web** : `/docagent/` (un navigateur sur `/` y est renvoyé en 302 tant que Next ne prend pas la racine). Design system Surfrider (tokens en variables CSS, thèmes clair et sombre, polices auto-hébergées), dépôt de fichier par glisser-déposer ou bouton. Les documents passent par `POST /api/ia/verifier` ([src/documents.js](src/documents.js)) : extension et signature vérifiées, lus en mémoire, jamais écrits sur disque, puis le même pipeline que `/api/ia/analyze`.

**Pas de nom de machine en public** : en mode public, une machine n'est désignée que par son rôle (« modèle principal », « modèle relecteur ») dans `/api/ia/*`, les rapports, les erreurs et curl. `/api/ia/status` expose `roles` : chaque agent, son rôle et ce qu'il fait pendant l'analyse.

**Conditions** ([src/meteo.js](src/meteo.js)) : tâche de fond toutes les 30 min, un appel groupé par API Open-Meteo (Marine et Forecast) pour tous les spots, résultat dans `conditions_cache`. Les écrans ne lisent que ce cache ; en cas de panne, les dernières conditions restent servies avec leur heure. `DOCAGENT_METEO=0` coupe la tâche.

**Hors ligne** : les heuristiques de la fiche sont dans [src/surf-heuristiques.js](src/surf-heuristiques.js), module pur (aucun import) que la PWA importe pour remplir une fiche sans réseau (`ficheHorsLigne`).

## Déploiement (container de la stack surf)

DocAgent tourne dans le container `docagent` de la stack surf sur nirox-server, construit avec le [Containerfile](Containerfile). La référence est le **plan technique** de l'équipe ; l'essentiel :

- **Modèles** : tout sur terminator, joint par Tailscale (gpt-oss-20b port 30000, gpt-oss-120b port 30012). Le PC et le Mac ne servent pas au site.
- **Configuration** : recopier [.env.serveur.example](.env.serveur.example) dans le `.env` de la stack.
- **Secrets podman** : `surf_admin_token`, `surf_mcp_token`, `surf_internal_token`, lus par [deploy/entrypoint.sh](deploy/entrypoint.sh). En production, il refuse de démarrer s'il en manque un.
- **Données** : volume `./data:/data:Z,U`, base `/data/fiches.db`. Les 22 spots viennent de [seed/spots.json](seed/spots.json), inclus dans l'image.
- **Validation** : `podman exec docagent npm run doctor` doit afficher `terminator` et `terminator-120b` en vert.

**Protections en mode public** (forcé par `NODE_ENV=production`) — chaque analyse fait travailler nos GPU :

| Protection | Défaut | Réglage |
|---|---|---|
| Toutes les routes `/api` et les écrans curl | 120 par minute et par IP | `DOCAGENT_RATE_LIGHT` |
| Écriture de fiches (toutes les voies, jamais exemptée) | 20 par 15 min et par IP | `DOCAGENT_RATE_FICHES` |
| Remplissage par IA | 30 par 15 min | `DOCAGENT_RATE_SURF` |
| Appels aux modèles : analyse, fiabilité (web et MCP), rapport, assistant | 10 par 15 min et par IP **pour chacun** (compteurs séparés) ; places sur les GPU partagées : 1 à la fois par IP, 4 au total | `DOCAGENT_RATE_ANALYZE`, `DOCAGENT_MAX_PER_IP`, `DOCAGENT_MAX_ANALYSES` |
| MCP HTTP (`/mcp`) | jeton bearer ; mêmes limites que le web (préparation = remplissage par IA, confirmation = écriture de fiches) | `surf_mcp_token` |
| Lectures du rendu serveur de Next | exemptées des limites (GET seulement) | en-tête `X-Surf-Interne` = `surf_internal_token` |
| Export CSV, `/api/ia/reset` | jeton `X-DocAgent-Admin` | `surf_admin_token` |
| Jetons | un jeton attendu vide ne valide jamais rien | — |
| CORS | aucun en production, `localhost:3000` en développement | `DOCAGENT_CORS_ORIGINS` |
| Adresses internes | URL et IP des machines masquées | — |

**Jour de la démo** : si le jury et la salle sortent par la même IP (wifi de l'événement), relever les limites sans redéployer — `DOCAGENT_RATE_LIGHT=300/1m`, `DOCAGENT_RATE_FICHES=60/15m`, `DOCAGENT_RATE_ANALYZE=40/15m` et `DOCAGENT_MAX_PER_IP=2` dans le `.env`, puis `podman-compose up -d --force-recreate docagent`.
