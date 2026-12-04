# Fiche technique : Frugal AI Challenge 2026

**Équipe CNAM2-ING34** · Nuit de l'Info 2026 · sujet national 2020 (Surfrider : suivre l'activité des surfeurs)
Site : https://surfrider-app.nirox-server.com · Code : ce dépôt · Tester hors connexion : [README](README.md#frugal-ai--tester-hors-connexion)

## Le besoin

Surfrider veut suivre la qualité de l'eau **toute l'année**, alors que la surveillance officielle ne couvre que
l'été. Les surfeurs sont dans l'eau en toute saison, mais remplir un formulaire sur une plage, avec un vieux
téléphone et peu ou pas de réseau, est un frein. **La fonctionnalité intelligente** : le surfeur raconte sa
session en une phrase, dans sa langue (*« 2 h ce matin aux Cavaliers, eau trouble, des sacs plastique »*), et
l'appli en fait une **fiche Surfrider** (spot, date, durée, fréquentation, produits, pollution), puis pose les
questions de relance sur ce qui manque. La fiche part au retour du réseau.

## Architecture

```
 Téléphone (PWA installée)                       Serveur de l'équipe
 ┌───────────────────────────────┐   réseau ?   ┌──────────────────────────────┐
 │ récit ──► heuristiques (14 Ko)│ ──── oui ──► │ API Node (Express, SQLite)   │
 │   └► fiche + relances, 0,015 ms│              │  └► modèle local gpt-oss-20b │
 │ file d'envoi (IndexedDB)      │ ◄── fiche ── │     (llama.cpp, 2 à 4 s)     │
 │ service worker (cache ~1 Mo)  │  422 octets  └──────────────────────────────┘
 └───────────────────────────────┘
```

- **Avec réseau** : le récit part au serveur ; un modèle **local** (machine de l'équipe, aucun service d'IA
  externe) remplit la fiche en sortie structurée, contrainte par un schéma (zod → grammaire JSON llama.cpp).
  Le spot est choisi dans la liste des spots connus : le modèle ne peut pas l'inventer.
- **Sans réseau, ou si le modèle ne répond pas en 20 s** : le **même module d'heuristiques** que le serveur
  (`api/src/surf/surf-heuristiques.js`, JavaScript pur, partagé avec le site) tourne dans le téléphone :
  mots-clés, nombres, heures, durées, spots gardés en cache. La fiche est mise en file (IndexedDB) et envoyée
  une seule fois au retour du réseau (identifiant client : pas de doublon).
- **Service worker** (Serwist) : précache de l'appli (~1 Mo, carte exclue) ; l'appli s'ouvre en mode avion.

## Technologies et modèles

| Brique | Choix | Pourquoi |
|---|---|---|
| Site | Next.js 16, React 19, Tailwind 4, PWA (Serwist), Dexie | rendu serveur léger, appli installable et hors ligne |
| API | Node 24, Express 5, `node:sqlite`, zod 4 | une seule base SQLite, aucun service externe |
| IA en ligne | gpt-oss-20b (modèle principal), llama.cpp, sur une machine de l'équipe | données jamais envoyées à un tiers ; un gros modèle (gpt-oss-120b) seulement pour le second avis de fiabilité, pas pour la fiche |
| IA hors ligne | règles et mots-clés en JavaScript (14 Ko) | aucun modèle à télécharger sur le téléphone, réponse instantanée |
| Langues | récit en français, anglais, espagnol, portugais, arabe (dont hassaniya, en ligne) ; interface FR/EN | relances dans la langue du récit ; hors ligne : FR, EN, ES, PT |

## Pourquoi c'est frugal

- **Pas de modèle dans le téléphone** : 14 Ko de règles au lieu de centaines de Mo de poids ; la fiche est
  prête en 0,015 ms, sur n'importe quel téléphone.
- **L'IA seulement quand elle apporte quelque chose** : en ligne, elle comprend mieux les récits libres et
  les autres langues ; sans elle, l'appli reste entièrement utilisable (repli explicite, signalé à l'écran).
- **Petit modèle pour la tâche courante** : le 20b fait la fiche ; le 120b ne sert qu'au second avis
  d'Info ou intox.
- **Peu d'octets sur le réseau** : 13 Ko par visite une fois en cache, 422 octets par fiche envoyée ; la carte
  (1,1 Mo) n'est chargée que si on l'ouvre.
- **Données minimales** : pas de compte obligatoire, ni nom ni e-mail ; identifiant d'appareil aléatoire.

## Résultats et mesures (4 décembre 2026)

| Mesure | Valeur |
|---|---|
| Première visite, page de saisie (tout compris) | 269 Ko transférés, dont 188 Ko de JavaScript |
| Visites suivantes (cache hors ligne) | 13 Ko transférés |
| Mise en cache pour le hors ligne (une fois) | 970 Ko, carte exclue |
| Mémoire JavaScript : page de saisie / carte | 6,1 Mo / 8,9 Mo |
| Fiche sans réseau, dans le téléphone | 0,015 ms par récit, module de 14 Ko |
| Fiche avec l'IA (serveur de l'équipe) | 2 à 4 s |
| Fiche envoyée au serveur | 422 octets |

Environnement : ordinateur portable récent, Chromium, affichage téléphone 375 × 812, service worker actif ;
IA sur une machine de l'équipe (llama.cpp). Scénario hors ligne testé dans le navigateur (mode hors
connexion) : ouverture de l'appli, fiche préparée, mise en file, envoi automatique au retour du réseau, sans
doublon ; la vidéo le montre sur un téléphone en mode avion. Méthode et détails :
https://surfrider-app.nirox-server.com/methode

## Réponses incertaines et données personnelles

- Les champs non trouvés restent vides et deviennent des **questions de relance** ; rien n'est inventé. Un spot
  deviné depuis un autre alphabet est signalé « à vérifier ».
- La fiche est toujours **montrée avant l'envoi** ; l'utilisateur corrige et confirme.
- Les symptômes (donnée de santé) ne passent jamais par l'IA : déclarés à part, avec consentement explicite,
  jamais affichés publiquement.

## Limites et perspectives

- Hors ligne, les heuristiques comprennent moins bien les récits très libres et ne couvrent pas l'arabe ni
  le hassaniya (en ligne seulement). Piste : un petit modèle quantifié (WebAssembly/ONNX) téléchargé à la
  demande, pour les téléphones qui le supportent.
- La première visite doit se faire avec réseau (installation de la PWA).
- Les mesures viennent d'un seul appareil ; à refaire sur un téléphone d'entrée de gamme.
- Pas encore d'interaction vocale : la dictée du clavier du téléphone fonctionne dans le champ récit.
