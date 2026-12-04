# API de Surfrider App (surf-api)

L'API (`api/`, container `surf-api`) est le service unique derrière Surfrider App : elle stocke les fiches
de session, sert l'API, la version terminal (curl), la page « Vérifier un document » (`/docagent`) et le
serveur MCP, et orchestre les agents d'IA. **DocAgent** désigne la vérification de documents par ces
agents (`src/documents/`), née du défi **DocAgent** (Quicky Prime) de la Nuit de l'Info 2026 ; l'API sert aussi
**Info ou intox ?**, **IA qu'à demander** (MCP), **curl-moi ça** et **Copilote responsable** (mode sans IA).

Présentation générale, démarrage local, contrat d'API, commandes curl, branchement MCP et limites du
jour J : voir le [README racine](../README.md). Cette page détaille le fonctionnement interne.

## Agents et modèles

Deux modèles qui se vérifient, choisis par le benchmark (plus bas) :

- le **modèle principal** (`gpt-oss-20b`) fait tout le travail de production des agents ;
- le **modèle relecteur** (`gpt-oss-120b`), indépendant et plus grand, confirme ou écarte chaque alerte
  de cohérence et donne un second avis sur la fiabilité. Le désaccord entre les deux est affiché comme une
  incertitude chiffrée.

Les modèles tournent sur une machine de l'équipe, jointe par un réseau privé : aucun document ne part vers
un service d'IA externe, pas de clé API ni de coût par requête. Chaque rapport indique où sont allées les
données et les tokens consommés. En public, un modèle n'est jamais désigné que par son rôle.

```
                                                       modèle principal │ modèle relecteur
Texte ─► Analyste ─┬─► Correcteur ─► Synthèse                           │
                   ├─► Cohérence ◄── base de connaissances (RAG) ───────┼─► confirme ou écarte
                   ├─► Structureur                                      │   chaque alerte
                   └─► Fiabilité (avis 1) ──────────────────────────────┼─► Fiabilité (avis 2)
                         │      moyenne + incertitude = demi-écart entre les deux avis
                         ▼
          Rapport ─► page /docagent · widget <doc-agent> · export Markdown / JSON · MCP · curl
```

| Agent | Rôle |
|---|---|
| Analyste | lit le document en premier : type, sujet, public, sections ; les autres partent de son analyse |
| Structureur | extrait les champs, les dates et les actions à faire (qui, quoi, quand) |
| Cohérence | compare chiffres, dates et affirmations entre eux et avec la base de connaissances ; refait les calculs |
| Fiabilité | note sources, précision des chiffres, neutralité, nuance et cohérence, de 0 à 10 chacun |
| Correcteur | corrige orthographe, grammaire et style, sans changer le sens |
| Synthèse | résume le texte corrigé en une phrase et quelques points clés |
| Vérification croisée | le modèle relecteur relit les alertes et note la fiabilité de son côté |

Les mêmes modèles servent le **remplissage d'une fiche par récit** (`/api/ia/surf/session` et l'outil
MCP `preparer_session`), l'**assistant** (`/api/ia/chat`) et le **rapport Surfrider** (`/api/ia/rapport`).

**Repli** : si le modèle principal ne répond pas, la requête passe au suivant ; si aucun ne répond, des
heuristiques et des vérifications par calcul répondent quand même, en temps borné. Les heuristiques de la
fiche sont dans `src/surf/surf-heuristiques.js`, module pur que la PWA réutilise hors ligne.

## Récits dans d'autres langues

Un surfeur peut raconter sa session en français, anglais, espagnol, portugais, arabe standard ou dialectal
(hassaniya, darija…), ou dans une autre langue que le modèle comprend. La fiche reste en français pour Surfrider.

| Étape | Avec modèle (terminator) | Sans modèle ni réseau (téléphone) |
|---|---|---|
| Compréhension | consigne multilingue ; textes libres traduits en français | mots-clés fr, en, es, pt et quelques mots arabes (`surf-heuristiques.js`) |
| Spot | **liste fermée** des spots connus dans le schéma JSON : le décodage contraint ne peut rendre qu'un nom officiel | noms en alphabet latin seulement ; sinon relance |
| Langue | repérage (alphabet arabe, petits mots) puis code ISO du modèle | repérage seul (`detecterLangue`) |
| Relances | dans la langue du récit (fr, en, es, pt, ar ; anglais pour les autres) | idem |

Un récit écrit dans un autre alphabet ne permet pas de comparer les noms : le spot choisi par le modèle est alors
signalé « à vérifier », dans la langue du récit. Mesuré le 4 décembre 2026 avec gpt-oss-20b : un même récit en
anglais, espagnol, portugais et arabe donne spot, ville, durée, nombre de pratiquants et pollution corrects ; un
récit en dialecte écrit par nous (pas par un locuteur du hassaniya) retrouve le spot et la durée, pas le nombre.

## Commandes

```bash
npm install
cp .env.example .env    # renseignez OLLAMA_URL (voir Configuration)
npm start               # port 3000 par défaut ; PORT=3001 à côté du site Next en développement
```

- `npm test` : tous les tests, avec de faux serveurs de modèles (aucun modèle requis).
- `npm run offline` : aucun appel aux modèles (heuristiques seulement).
- `npm run doctor` : diagnostic avant la démo (chaque entrée de `OLLAMA_URL`, vrai appel, vitesse, exercice de bascule).
- `npm run bench` : benchmark des modèles de `bench/models.json` sur `bench/cases.js`.
- `npm run mcp` : serveur MCP en stdio (outils d'analyse de document), en plus du MCP HTTP `/mcp`.
- `node scripts/rattacher-qualite.js <csv>` : rattache à chaque spot la qualité officielle des eaux de
  baignade (CSV data.gouv.fr, source et date dans la `_note` de `seed/spots.json`).

## Fichiers

| Fichier | Rôle |
|---|---|
| `src/server.js` | montage seul : en-têtes, limites partagées, routeurs de chaque domaine, erreurs |
| `src/commun/guard.js` | limites par IP, places sur les modèles, jetons, `requireAdmin`, en-têtes communs, masquage des adresses |
| `src/commun/llm.js` | appel des modèles (Ollama ou llama.cpp), sortie JSON contrainte par schéma, files, bascule, sonde de santé |
| `src/commun/db.js`, `src/commun/schema.sql` | base SQLite, migration idempotente, sérialiseur public unique |
| `src/comptes/` | comptes, sessions de connexion, rôles (à venir) |
| `src/fiches/fiches.js`, `src/fiches/routes.js` | fiches de session (`/api/fiches`, validation zod stricte), route `/api/ia/rapport` |
| `src/fiches/rapport.js` | rapport Surfrider |
| `src/surf/surf.js`, `src/surf/surf-heuristiques.js`, `src/surf/routes.js` | récit → brouillon de fiche et relances (`/api/ia/surf/session`) |
| `src/surf/surf-commun.js` | vocabulaire et formats partagés avec le web, curl et le MCP (module pur) |
| `src/surf/meteo.js` | conditions Open-Meteo toutes les 30 min, gardées dans `conditions_cache` |
| `src/terminal/terminal.js`, `src/terminal/ecrans.js` | version terminal : écrans texte sur 80 colonnes, `POST /sessions`, `/verifier` |
| `src/mcp/mcp-http.js`, `src/mcp/mcp.js` | MCP HTTP (jeton bearer) et MCP stdio |
| `src/documents/routes.js` | DocAgent : `/api/ia/analyze`, `/verifier`, `/reports/:id/export`, `/knowledge`, et `/fiabilite`, `/chat`, `/status`, `/reset` |
| `src/documents/agents.js`, `src/documents/orchestrator.js` | les agents, chacun en version IA et heuristique ; enchaînement et parallélisme |
| `src/documents/checks.js` | vérifications par calcul : dates, jours de la semaine, montants, TVA, horaires |
| `src/documents/rag.js`, `knowledge/` | base de connaissances BM25 en mémoire, hors ligne |
| `src/documents/assistant.js` | assistant documentaire |
| `src/documents/documents.js` | lecture des fichiers déposés (.txt, .md, .pdf, .docx), en mémoire, jamais écrits sur disque |
| `src/documents/export.js`, `src/documents/rapports.js` | export Markdown/JSON, rapports gardés en mémoire pour l'export |
| `seed/spots.json` | les 22 spots, avec site officiel et qualité des eaux de baignade |
| `seed/sessions-demo.json` | fiches de démonstration (badge « démo », hors export et rapport) |
| `scripts/` | `doctor.js` (diagnostic), `rattacher-qualite.js` (qualité officielle des spots) |
| `public/` | page `/docagent` et widget `<doc-agent>` |

## Intégrer le widget

```html
<script type="module" src="/docagent/docagent-widget.js"></script>
<doc-agent target="#mon-champ"></doc-agent>
```

Le widget émet `docagent:done` (détail = rapport complet) et peut réécrire le champ ciblé avec le texte corrigé.

## Configuration

| Variable | Défaut | Effet |
|---|---|---|
| `OLLAMA_URL` | `http://localhost:11434` | serveurs de modèles séparés par des virgules, au format `[nom=]url[=modèle]` ; préfixe `llamacpp+` pour llama.cpp. La 1re entrée est le modèle principal, la 2e le relecteur, les suivantes des secours. Le nom est une étiquette interne, jamais affichée en public |
| `SURF_ROUTES` | — | envoyer un agent vers une autre entrée, ex. `correcteur=relecteur` (routes : analyste, structureur, coherence, fiabilite, correcteur, synthese, verification) |
| `DOCAGENT_MODEL` | `qwen3:14b` | modèle utilisé quand une entrée de `OLLAMA_URL` n'en précise pas |
| `DOCAGENT_REASONING` | `low` | effort de raisonnement des modèles gpt-oss sous llama.cpp (`low`, `medium`, `high`) |
| `DOCAGENT_TIMEOUT_MS` | `180000` | durée max d'un appel |
| `DOCAGENT_FIRST_TOKEN_MS` | `45000` | aucun token reçu après ce délai → bascule |
| `DOCAGENT_IDLE_MS` | `15000` | flux coupé depuis ce délai → bascule |
| `DOCAGENT_PARALLEL` | `2` par entrée | appels simultanés max, ex. `principal=3,relecteur=1` |
| `DOCAGENT_QUEUE_MS` | `60000` | attente max dans la file d'une entrée avant de passer à la suivante |
| `DOCAGENT_HEALTH_MS` | `15000` | période de la sonde de santé |
| `SURF_OFFLINE` | — | `1` = jamais d'appel aux modèles |
| `SURF_DB` | `./data/fiches.db` | base SQLite (`:memory:` dans les tests) |
| `SURF_METEO` | `1` | `0` coupe la tâche Open-Meteo |
| `SURF_CORS_ORIGINS` | `http://localhost:3000` hors production | origines autorisées ; aucune en production |
| `SURF_MCP_TOKEN` | — | jeton du MCP HTTP en local (en production : secret podman) |
| `PORT`, `HOST` | `3000` | écoute HTTP |

Exemples complets : [.env.example](.env.example) (poste de développement) et
[.env.serveur.example](.env.serveur.example) (container de production).

## Benchmark des modèles

`npm run bench` évalue chaque modèle sur un jeu de test aux **réponses connues** (`bench/cases.js`) :
4 documents fictifs avec des erreurs placées exprès (contradictions, calculs faux, conflits avec la base
de connaissances, fautes), un document sans erreur (pour compter les fausses alertes), 6 textes fiables ou
douteux, et 14 alertes vraies ou fausses à faire trier par le relecteur. Détail : [`bench/RESULTATS.md`](bench/RESULTATS.md).

Résultats du 3 décembre 2026 (une exécution par modèle : un écart de ±7 points est dans le bruit) :

| Rôle | 1er | Ensuite |
|---|---|---|
| Producteur | gpt-oss-120b (100) | gpt-oss-20b (94) · qwen3:14b (92) · phi4:14b, gemma3:12b (90) · qwen3:8b (82) · llama3.1:8b (79) · mistral-nemo:12b (75) |
| Relecteur | gpt-oss-120b (100) | qwen3:14b, gpt-oss-20b, gemma3:12b, mistral-small3.2 (92) · qwen3:8b (87) |

Enseignements :
- **gpt-oss-20b** est le modèle principal : presque au niveau du 120b et plus de deux fois plus rapide
  (≈ 126 s contre ≈ 285 s sur le jeu de test), en raisonnement « low ».
- **gpt-oss-120b** est le relecteur : le meilleur au tri des alertes, et plus lent, ce qui convient à un
  second avis ponctuel.
- **Aucun modèle ne voit que le 12 décembre 2026 n'est pas un mardi**, et plusieurs ratent
  « 3 × 200 € = 500 € ». D'où `src/documents/checks.js` : jours de la semaine, multiplications, totaux, TVA/TTC,
  ordre des dates et des horaires sont **vérifiés par calcul** (certains, donc pas soumis au relecteur).
- Le critère fiabilité est saturé (100 pour tous) : le jeu de test est trop facile sur ce point.

## Robustesse

Tout est couvert par `test/chaos.test.js` (faux serveurs de modèles qu'on fait tomber exprès) :

| Panne | Ce qui se passe |
|---|---|
| Serveur de modèle figé (connexion ouverte, aucune réponse) | bascule après `DOCAGENT_FIRST_TOKEN_MS`, entrée écartée |
| Flux coupé en pleine réponse | bascule après `DOCAGENT_IDLE_MS`, entrée écartée |
| Erreur HTTP 500 ou serveur éteint | bascule immédiate, entrée écartée 10 à 20 s |
| Réponse mal formée (JSON invalide, tronqué) | essai sur un autre modèle, puis 2e chance ; entrée **non** écartée |
| Serveur sain mais saturé | file d'attente par entrée ; au-delà de `DOCAGENT_QUEUE_MS`, la requête part ailleurs |
| Relecteur indisponible | la vérification passe sur l'entrée suivante d'une **autre famille** de modèle |
| Tous les modèles en panne | heuristiques et vérifications par calcul : l'analyse répond toujours |
| Modèle qui revient | la sonde de santé le réintègre sans redémarrage |
| Client qui ferme la page | les appels en cours sont coupés, rien n'est relancé |
| Erreur imprévue dans le serveur | journalisée, le serveur ne s'arrête pas |

`GET /api/ia/status` donne le rôle de chaque agent et l'état de chaque modèle, désigné par son rôle.

## Production (container de la stack surf)

- **Image** : [Containerfile](Containerfile), `NODE_ENV=production`, ce qui force le mode public.
- **Configuration** : recopiez [.env.serveur.example](.env.serveur.example) dans le `.env` de la stack et
  remplacez `<hote-modeles>` par l'adresse du serveur de modèles.
- **Secrets podman** : `surf_admin_token`, `surf_mcp_token`, `surf_internal_token`, `surf_admin_password`,
  lus par [deploy/entrypoint.sh](deploy/entrypoint.sh) et exportés en `SURF_ADMIN_TOKEN`, `SURF_MCP_TOKEN`,
  `SURF_INTERNAL_TOKEN`, `SURF_ADMIN_PASSWORD`. Sans l'un d'eux, le container refuse de démarrer.
- **Données** : volume `./data:/data:Z,U`, base `/data/fiches.db`. Spots et fiches de démonstration
  viennent de `seed/`, inclus dans l'image.
- **Validation** : `podman exec surf-api npm run doctor` doit afficher le modèle principal et le
  modèle relecteur en vert.

**Protections du mode public** :

| Protection | Défaut | Réglage |
|---|---|---|
| Toutes les routes `/api`, `/mcp` et les écrans curl | 120 par minute et par IP | `SURF_RATE_LIGHT` |
| Écriture de fiches (toutes les voies, jamais exemptée) | 20 par 15 min et par IP | `SURF_RATE_FICHES` |
| Remplissage par IA | 30 par 15 min | `SURF_RATE_SURF` |
| Analyse, fiabilité, rapport, assistant | 10 par 15 min et par IP pour chacun ; 1 analyse à la fois par IP, 4 au total | `DOCAGENT_RATE_ANALYZE`, `DOCAGENT_MAX_PER_IP`, `DOCAGENT_MAX_ANALYSES` |
| MCP HTTP | jeton bearer ; préparation = remplissage par IA, confirmation = écriture de fiches | `surf_mcp_token` |
| Lectures du rendu serveur de Next | exemptées des limites (GET seulement) | en-tête `X-Surf-Interne` = `surf_internal_token` |
| Export CSV, `/api/ia/reset` | jeton `X-Surf-Admin` | `surf_admin_token` |
| Jetons | un jeton attendu vide ne valide jamais rien | — |
| CORS | aucun en production | `SURF_CORS_ORIGINS` |
| Adresses des modèles | jamais dans une réponse publique | — |

Jour de la démo : voir « Limites par IP et jour J » dans le [README racine](../README.md). Pour les
analyses, vous pouvez aussi relever `DOCAGENT_RATE_ANALYZE=40/15m` et `DOCAGENT_MAX_PER_IP=2`.
