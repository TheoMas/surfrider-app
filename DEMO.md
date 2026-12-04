# Démonstrations par défi

Ce que chaque défi demande de montrer, et comment le montrer sur le site en ligne :
**https://surfrider-app.nirox-server.com**. Chaque démo tient en 2 à 4 minutes.

## Avant toute démo

- [ ] Sujet Surfrider choisi sur la page de l'équipe.
- [ ] `GET /api/ia/status` : modèle principal et modèle relecteur `up` (sinon les démos d'IA passent en mode sans modèle).
- [ ] Si le jury est derrière le même wifi que la salle : limites relevées (README, « Limites par IP et jour J »).
- [ ] Un téléphone avec l'appli installée (menu du navigateur → « Ajouter à l'écran d'accueil »), ouverte une fois en ligne.
- [ ] Un jeton MCP de démo, à donner dans le formulaire de rendu (jamais dans le dépôt).

## Sujet national : Surfrider

1. Accueil → « Trouver mon spot » : spot le plus proche, houle, vent, dernières pollutions.
2. « Nouvelle session » → récit : *« Session de 2 h ce matin aux Cavaliers à Anglet, eau trouble, des sacs plastique, une vingtaine de surfeurs. »*
3. Montrer la fiche pré-remplie, la relance (« À quelle heure… »), l'aperçu, puis « Confirmer l'envoi ».
4. « Voir la fiche » → déclarer un symptôme : case de consentement non cochée par défaut, rien d'affiché en public.
5. `/admin` (jeton admin) : chiffres clés, graphiques, export CSV, « Générer le rapport ».

## DocAgent

1. `/docagent` : déposer un document (PDF, Word ou texte) → analyse par plusieurs agents : corrections,
   incohérences et informations manquantes, structure, fiabilité, synthèse ; second avis du modèle relecteur.
2. `/assistant` : coller un texte, demander *« Corrige les fautes du deuxième paragraphe »* → modifications
   affichées en avant/après, **appliquées seulement après validation**, puis export du résultat.
3. En terminal : `curl -F fichier=@rapport.pdf https://surfrider-app.nirox-server.com/verifier`.

## Info ou intox ?

Le défi demande **au moins 3 exemples** : une info fiable, une trompeuse, un cas difficile.

1. `/verifier` → les trois exemples préparés, un clic chacun :
   - « Le classement officiel des eaux de baignade » → **plutôt fiable** ;
   - « Toutes les plages contaminées » → **douteux** ;
   - « Surfer après de fortes pluies » → **à vérifier**.
2. Pour chacun : score sur 100, note de chaque critère avec les phrases citées, **marge d'incertitude** (désaccord
   entre les deux modèles), ce qui reste invérifiable.
3. Présentation de la méthode et des limites : `/methode#info-ou-intox` (critères et poids, formule, seuils, limites).

## Frugal AI

Le défi demande **un scénario avec connexion et un sans connexion**, avec les mesures.

1. **Avec connexion** : récit → fiche préparée par l'IA de l'équipe en 2 à 4 s.
2. **Sans connexion** (téléphone en mode avion) : ouvrir l'appli installée → elle s'ouvre ; récit → fiche préparée
   **dans le téléphone**, sans IA ni réseau ; « Confirmer l'envoi » → « Fiche gardée sur le téléphone », bandeau
   « Hors ligne · 1 fiche en attente ».
3. Couper le mode avion → la fiche part toute seule, sans doublon ; elle apparaît dans « Mes sessions ».
4. **Autres langues** : récit en anglais, espagnol, portugais ou arabe → fiche en français, relances dans la
   langue du récit (en ligne : par l'IA ; hors ligne : anglais, espagnol, portugais par le téléphone).
5. Mesures : `/methode`, section « Frugalité » (poids, cache, mémoire, temps avec et sans IA, octets envoyés,
   environnement de test).

## IA qu'à demander (MCP)

```bash
claude mcp add --transport http surf https://surfrider-app.nirox-server.com/mcp --header "Authorization: Bearer <jeton>"
```

1. Demander à Claude : *« J'ai surfé 2 h à Anglet ce matin, l'eau était trouble. »*
2. Claude appelle `preparer_session` → brouillon et relances, **rien n'est enregistré**.
3. Répondre « oui » → `confirmer_session` (brouillon valable 10 min, utilisable une fois).
4. Montrer la fiche sur le site, puis dans `curl https://surfrider-app.nirox-server.com/sessions`.
5. Sécurité : sans jeton, `/mcp` répond 401 ; les récits sont rendus comme données, jamais comme consignes.
6. **Notre propre IA utilise aussi ce MCP** : la bulle « Assistant », en bas à droite de chaque page, est un client
   du même serveur MCP, piloté par les modèles locaux de l'équipe. Demander *« Les conditions aux Cavaliers ? »*
   (outil `conditions_spot`), puis *« J'ai surfé 2 h ce matin à La Barre, eau trouble »* (`preparer_session`) :
   la fiche s'affiche en carte, **« Envoyer la fiche »** l'enregistre (elle apparaît dans « Mes sessions »),
   **« Modifier dans le formulaire »** l'ouvre pré-remplie. L'assistant n'a pas accès à `confirmer_session` :
   rien n'est enregistré sans le clic de l'utilisateur.

## curl-moi ça

```bash
curl https://surfrider-app.nirox-server.com
```

1. Accueil (éliminatoire), puis `/spots`, `/spots/anglet-les-cavaliers`, `/sessions`, `/stats`.
2. Interaction : `curl https://surfrider-app.nirox-server.com/sessions -d "spot=anglet-les-cavaliers&duree=90&eau=trouble&dechets=oui"`
   → la fiche apparaît dans `curl …/sessions` **et** sur le site, badge « non vérifiée ».
3. Panache : `/stats` (barres), `/vague` (animation de moins de 3 s).
4. Tester depuis un autre réseau (partage 4G) ; sous Windows, `curl.exe`.
