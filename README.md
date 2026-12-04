# Surfrider App

Surfrider App permet aux surfeurs, baigneurs et pratiquants de la côte basque et landaise de raconter leur
session en quelques mots et d'en faire une **fiche** : spot, durée, discipline, fréquentation, pollution
observée. Les fiches alimentent le tableau de bord et le rapport de Surfrider. Les conditions du moment
(houle, vent, eau) et la qualité officielle des eaux de baignade sont affichées pour chaque spot.

Site en ligne : **https://surfrider-app.nirox-server.com**

> Projet étudiant de la Nuit de l'Info 2026, sans lien officiel avec Surfrider Foundation Europe.
> Données météo : Open-Meteo.com.

## Les faces de l'application

Une seule base de fiches, quatre façons d'y accéder :

| Face | Adresse | Pour qui |
|---|---|---|
| **Site web et PWA** | `/` (spots, mes sessions, nouvelle session, Info ou intox, assistant, tableau de bord) | téléphone d'abord, fonctionne hors ligne |
| **Vérifier un document** | `/docagent` | dépôt d'un document, vérifié par plusieurs agents d'IA |
| **Version terminal** | `curl https://surfrider-app.nirox-server.com` | texte sur 80 colonnes, en couleurs, sans navigateur |
| **Serveur MCP** | `/mcp` (jeton bearer) | un assistant d'IA (Claude, autre client MCP) lit les spots et enregistre une fiche après confirmation |

## Architecture

```
            navigateur / PWA                    curl, wget              client MCP
                   │                                 │                      │
                   ▼                                 ▼                      ▼
         ┌──────────────────┐   /api/fiches   ┌──────────────────────────────────────┐
         │   Site Next.js   │ ──────────────► │              DocAgent                │
         │ (interface seule)│   /api/ia       │ fiches (SQLite) · écrans curl · /mcp │
         └──────────────────┘                 │ agents d'IA · heuristiques sans IA   │
                                              └──────┬──────────────┬────────────────┘
                                                     │              │
                                     modèle principal│              │modèle relecteur
                                       (gpt-oss-20b) │              │ (gpt-oss-120b)
                                                     ▼              ▼
                                   Open-Meteo (houle, vent, eau) · data.gouv.fr (qualité des eaux)
```

| Rôle | Ce qu'il fait |
|---|---|
| **Site Next.js** (`web/`) | Toute l'interface et la PWA, rien d'autre : pas de base, pas de logique métier. Il lit `/api/fiches` en rendu serveur ; le navigateur appelle `/api/ia` pour les traitements longs. |
| **Service DocAgent** (`docagent/`) | Stocke les fiches (SQLite), sert l'API, les écrans curl, la page `/docagent` et le MCP HTTP. Orchestre les agents d'IA ; sans modèle disponible, des heuristiques répondent quand même. |
| **Modèle principal** | Fait le travail des agents : récit → fiche, analyse de document, fiabilité d'un texte, rapport. |
| **Modèle relecteur** | Modèle indépendant et plus grand : confirme ou écarte chaque alerte du modèle principal et donne un second avis de fiabilité. Le désaccord est affiché comme une incertitude. |
| **Open-Meteo** | Conditions de chaque spot, interrogées toutes les 30 min et gardées en cache. Seules les coordonnées des spots sont envoyées, jamais une donnée d'utilisateur. |
| **data.gouv.fr** | Classement officiel de la qualité des eaux de baignade, rattaché une fois pour toutes à chaque spot (`docagent/scripts/rattacher-qualite.js`). |

Détail des agents et de la robustesse : [docagent/README.md](docagent/README.md). Détail du front et du
mode hors ligne : [web/README.md](web/README.md).

## Démarrer en local

Node 24. Deux terminaux :

```bash
# 1. DocAgent sur le port 3001 (sans modèle accessible, il passe en heuristiques)
cd docagent
npm install
cp .env.example .env          # puis renseignez OLLAMA_URL si vous avez un serveur de modèles
PORT=3001 npm start

# 2. Le site sur le port 3000
cd web
npm install
cp .env.example .env.local
npm run dev                   # http://localhost:3000
```

- `cd docagent && npm test` : tests (aucun modèle requis).
- `cd docagent && npm run offline` : DocAgent sans aucun appel à un modèle.
- `cd web && npm run lint && npm run build` : vérification du front.

## Contrat d'API (résumé)

Deux préfixes. **`/api/fiches`** : les données, jamais de modèle d'IA, réponse immédiate.

| Méthode | Chemin | Rôle |
|---|---|---|
| GET | `/api/fiches/spots?lat=&lon=` | spots, triés par distance si une position est donnée |
| GET | `/api/fiches/spots/:id` | un spot : conditions en cache, qualité officielle, dernières sessions |
| GET | `/api/fiches/sessions?spot=&limit=` | dernières fiches publiques |
| GET | `/api/fiches/sessions?appareil=<id>` | « mes sessions » (en-tête `X-Appareil` égal à l'id) |
| GET | `/api/fiches/sessions/:id` | une fiche |
| POST | `/api/fiches/sessions` | créer une fiche (validation stricte), sans doublon grâce à `client_uuid` |
| POST | `/api/fiches/sessions/:id/symptomes` | symptômes, `consentement: true` obligatoire, appareil créateur seulement |
| GET | `/api/fiches/stats` | agrégats du tableau de bord |
| GET | `/api/fiches/export.csv` | export Surfrider (jeton admin) |

**`/api/ia`** : tout ce qui passe par un modèle (limites plus strictes).

| Méthode | Chemin | Rôle |
|---|---|---|
| POST | `/api/ia/surf/session` | récit → brouillon de fiche et relances (n'enregistre rien) |
| POST | `/api/ia/analyze` | analyse d'un texte par les agents (flux SSE, ou `?format=md` / `?format=json`) |
| POST | `/api/ia/verifier` | même analyse pour un fichier (.txt, .md, .pdf, .docx) |
| POST | `/api/ia/fiabilite` | Info ou intox : score, critères, incertitude |
| POST | `/api/ia/chat` | assistant documentaire |
| POST | `/api/ia/agent` | assistant du site (bulle) : outils du serveur MCP choisis par le modèle local, n'enregistre rien |
| POST | `/api/ia/rapport` | rapport Surfrider à partir des fiches |
| GET | `/api/ia/reports/:id/export` | export Markdown ou JSON d'un rapport |
| GET | `/api/ia/status` | rôle de chaque agent et état des modèles |

Aucune réponse publique ne contient `appareil_id` ni `client_uuid`.

## Version terminal (curl)

Un client `curl` ou `wget` reçoit du texte sur 80 colonnes. Ajoutez `?plain` pour retirer les couleurs.

```bash
curl https://surfrider-app.nirox-server.com                  # accueil
curl https://surfrider-app.nirox-server.com/aide             # toutes les commandes
curl https://surfrider-app.nirox-server.com/spots            # spots et conditions
curl https://surfrider-app.nirox-server.com/spots/anglet-les-cavaliers
curl https://surfrider-app.nirox-server.com/sessions         # 10 dernières fiches
curl https://surfrider-app.nirox-server.com/stats
curl https://surfrider-app.nirox-server.com/vague            # une vague animée

# Ajouter une fiche (statut « non vérifiée (envoyée depuis un terminal) », aucun champ de santé)
curl https://surfrider-app.nirox-server.com/sessions \
  -d "spot=anglet-les-cavaliers&duree=90&eau=trouble&dechets=oui"

# Vérifier un document
curl -F fichier=@rapport.pdf https://surfrider-app.nirox-server.com/verifier
```

Champs de `POST /sessions` : `spot` et `duree` (minutes, 1 à 600) obligatoires ; `date`, `discipline`,
`eau` (claire ou trouble), `dechets`, `odeur`, `mousse` (oui ou non), `pseudo` facultatifs.

**Sous Windows** (PowerShell 5, où `curl` est un alias d'une autre commande), tapez `curl.exe` et
écrivez la commande sur une seule ligne :

```powershell
curl.exe https://surfrider-app.nirox-server.com/spots
curl.exe https://surfrider-app.nirox-server.com/sessions -d "spot=anglet-les-cavaliers&duree=90&eau=trouble&dechets=oui"
curl.exe -F fichier=@rapport.pdf https://surfrider-app.nirox-server.com/verifier
```

## Brancher un assistant d'IA (MCP)

Le serveur MCP HTTP est sur `https://surfrider-app.nirox-server.com/mcp` et exige un jeton bearer,
transmis au jury avec le rendu. Remplacez `<jeton>` par sa valeur ; ne le publiez jamais.

Outils : `lister_spots`, `conditions_spot`, `lister_sessions`, `consulter_session`, `preparer_session`
(récit → brouillon, n'enregistre rien), `confirmer_session` (enregistre le brouillon après votre accord),
`verifier_fiabilite`, `rechercher_base`. Aucun outil ne modifie ni ne supprime une fiche existante, et
aucun ne touche aux symptômes.

**Claude Code**

```bash
claude mcp add --transport http surf https://surfrider-app.nirox-server.com/mcp --header "Authorization: Bearer <jeton>"
```

**Claude Desktop** : `claude_desktop_config.json` (menu Réglages → Développeur → Modifier la config),
via le pont `mcp-remote` (Node requis), puis redémarrez Claude Desktop :

```json
{
  "mcpServers": {
    "surf": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://surfrider-app.nirox-server.com/mcp",
               "--header", "Authorization: Bearer ${SURF_JETON}"],
      "env": { "SURF_JETON": "<jeton>" }
    }
  }
}
```

**Autres clients** (Cursor, VS Code, clients compatibles avec un modèle local…) : serveur MCP de type
HTTP « streamable », même adresse, même en-tête :

```json
{
  "mcpServers": {
    "surf": {
      "url": "https://surfrider-app.nirox-server.com/mcp",
      "headers": { "Authorization": "Bearer <jeton>" }
    }
  }
}
```

**Scénario de démo**

1. Dites à l'assistant : « J'ai surfé 2h à Anglet ce matin, l'eau était trouble ».
2. Il appelle `preparer_session` et vous montre le brouillon : spot, date, durée 2 h, eau trouble. Il peut
   vous poser une question si un point manque.
3. Répondez « oui » : il appelle `confirmer_session`.
4. La fiche apparaît sur le site (`/spots/<id>`, tableau de bord) et dans
   `curl https://surfrider-app.nirox-server.com/sessions`.

## Limites par IP et jour J

Toutes les routes sont limitées par IP (`DOCAGENT_RATE_LIGHT` : 120 requêtes par minute ; écriture de
fiches `DOCAGENT_RATE_FICHES` : 20 par 15 min, par toutes les voies). Si le jury et la salle sortent par
la même IP (wifi de l'événement), relevez les limites sans redéployer, dans le `.env` de la stack :

```bash
DOCAGENT_RATE_LIGHT=300/1m
DOCAGENT_RATE_FICHES=60/15m
```

puis `podman-compose up -d --force-recreate docagent`. Les autres réglages (analyses IA, MCP, jetons)
sont décrits dans [docagent/README.md](docagent/README.md).

## Respect des données

- **Pas de compte** : un pseudo libre (facultatif) et un identifiant d'appareil aléatoire, gardé dans
  votre navigateur. Ni nom, ni e-mail.
- **Symptômes** (donnée de santé, RGPD art. 9) : déclarés seulement depuis le site, par l'appareil qui a
  créé la fiche, avec un consentement explicite (case non cochée par défaut, horodaté). Ils sont stockés
  à part, n'apparaissent jamais dans curl, le MCP, les listes publiques ni les statistiques individuelles ;
  seul l'export admin les contient.
- **Fiches envoyées depuis un terminal** : marquées « non vérifiée (envoyée depuis un terminal) » et
  exclues de l'export Surfrider tant qu'elles ne sont pas relues.
- **Fiches de démonstration** : marquées « démo », exclues de l'export et du rapport.
- **Sorties vers Internet** : uniquement les coordonnées des spots vers Open-Meteo. Les modèles d'IA
  tournent sur une machine de l'équipe : aucun texte ne part vers un service d'IA externe.
- **Durée** : jusqu'à la fin de l'évaluation. La base et toutes ses sauvegardes sont ensuite supprimées.

## Défis couverts

| Défi | Où le voir |
|---|---|
| Sujet national Surfrider | site web et PWA, fiches de session, tableau de bord et rapport Surfrider |
| DocAgent | `/docagent`, `/assistant`, `curl -F … /verifier` : agents spécialisés, modèle relecteur, export |
| Info ou intox ? | `/verifier`, outil MCP `verifier_fiabilite` : score, critères, incertitude |
| IA qu'à demander | serveur MCP HTTP `/mcp` (préparer puis confirmer une fiche) |
| curl-moi ça | version terminal : accueil, spots, sessions, stats, vague, `POST /sessions` |
| Frugal AI | PWA hors ligne, heuristiques sans modèle dans le téléphone, mesures sur `/methode` |
| Copilote responsable | mode dégradé sans IA, données de santé protégées, `/methode` |

## Organisation du dépôt

| Dossier | Contenu |
|---|---|
| `web/` | site Next.js et PWA ([README](web/README.md)) |
| `docagent/` | service DocAgent : API, agents, curl, MCP ([README](docagent/README.md)) |
| `docagent/seed/` | spots (avec qualité officielle) et fiches de démonstration |

Licence : voir [LICENSE](LICENSE).
