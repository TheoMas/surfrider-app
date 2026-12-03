# Héberger DocAgent sur le serveur — guide pour l'administrateur

Merci d'héberger notre projet pour la Nuit de l'Info ! Ce guide tient en 4 étapes, une vingtaine de minutes.

## Ce que fait le site (et ce qu'il ne fait pas)

- C'est une application **Node.js** (express) sans base de données : tout est en mémoire, rien n'est écrit sur le disque.
- Elle n'appelle **aucun service sur Internet**. Les modèles d'IA tournent sur les machines de notre équipe, jointes **uniquement par Tailscale**. L'accès au port 30000 a été testé depuis ton serveur ; le port 30012 vient d'être ajouté à la règle et sera vérifié par `npm run doctor` à l'étape 2 :

  | Machine | Adresse vue de ton serveur | Port | Modèle |
  |---|---|---|---|
  | terminator | 100.94.212.119 | 30000 | gpt-oss-20b (tous les agents) |
  | terminator | 100.94.212.119 | 30012 | gpt-oss-120b (relecture) |

- Elle écoute sur **127.0.0.1:3000** seulement : c'est ton proxy (Caddy ou nginx) qui la publie.
- En mode public, elle se protège elle-même : limite de requêtes par IP, nombre d'analyses simultanées plafonné, adresses internes masquées.

## Prérequis

- **Node.js 22 ou plus** : `node -v`. Sinon, par exemple : `curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs`
- `sudo` pour installer le service systemd.
- Un **nom de domaine** (ou sous-domaine) qui pointe vers le serveur, pour le HTTPS.

## 1. Décompresser

```bash
mkdir -p ~/docagent && tar -xzf docagent.tar.gz -C ~/docagent
```

## 2. Installer et lancer le service

```bash
bash ~/docagent/deploy/remote-install.sh docagent --install
```

Le script :
1. vérifie la version de Node et installe les dépendances (`npm ci`) ;
2. crée `~/docagent/.env` à partir de `.env.serveur.example`, avec un jeton d'administration généré ;
3. installe le service systemd `docagent` (utilisateur courant, durci : aucune écriture disque) et le démarre ;
4. lance `npm run doctor`, qui vérifie que les modèles de terminator répondent et qu'un vrai appel aboutit.

Tout doit finir en vert. Le service redémarre seul après un plantage ou un redémarrage du serveur.

## 3. Publier avec le proxy

Remplacer `docagent.example.fr` par le domaine choisi, puis :

- **Caddy** : ajouter le bloc de `~/docagent/deploy/Caddyfile.example` au Caddyfile, puis `sudo systemctl reload caddy` (HTTPS automatique).
- **nginx** : copier `~/docagent/deploy/nginx.conf.example` dans `/etc/nginx/sites-available/docagent`, l'activer, `sudo nginx -t && sudo systemctl reload nginx`, puis `sudo certbot --nginx -d ton-domaine`.

Point important pour les deux : la progression des analyses arrive en flux (SSE), donc **pas de mise en tampon** et un délai de lecture d'au moins 300 s. Les exemples sont déjà réglés ainsi.

## 4. Vérifier

```bash
curl -s https://ton-domaine/api/status | head -c 300
```

On doit voir `"available":true` et les machines `terminator` et `terminator-120b`. Ouvrir ensuite le domaine dans un navigateur.

## Si tu as déjà installé une version précédente

La configuration des modèles a changé : tout passe désormais par terminator (ports 30000 et 30012). La mise à jour ne touche jamais à ton `.env`, donc il faut y reporter le changement à la main :

```bash
tar -xzf docagent.tar.gz -C ~/docagent && bash ~/docagent/deploy/remote-install.sh docagent
cd ~/docagent && grep -E '^(OLLAMA_URL|DOCAGENT_PARALLEL)=' .env.serveur.example
```

Recopie ces deux lignes dans `~/docagent/.env` à la place des anciennes, puis :

```bash
sudo systemctl restart docagent && npm run doctor
```

`doctor` doit afficher `terminator` et `terminator-120b` en vert.

## Au quotidien

| Besoin | Commande |
|---|---|
| Voir le journal | `journalctl -u docagent -f` |
| Redémarrer | `sudo systemctl restart docagent` |
| Arrêter | `sudo systemctl stop docagent` |
| Diagnostic des machines | `cd ~/docagent && npm run doctor` |
| Mettre à jour (nouvelle archive de notre part) | `tar -xzf docagent.tar.gz -C ~/docagent && bash ~/docagent/deploy/remote-install.sh docagent` |

La mise à jour ne touche jamais au `.env` existant.

## Réglages (`~/docagent/.env`)

Les valeurs par défaut conviennent ; à ajuster seulement si besoin, puis `sudo systemctl restart docagent`.

| Variable | Défaut | Rôle |
|---|---|---|
| `DOCAGENT_RATE_ANALYZE` | `10/15m` | analyses par IP |
| `DOCAGENT_MAX_PER_IP` | `1` | analyses simultanées par IP |
| `DOCAGENT_MAX_ANALYSES` | `4` | analyses simultanées au total |
| `DOCAGENT_RATE_SURF` | `30/15m` | fiches de session par IP |
| `PORT` / `HOST` | `3000` / `127.0.0.1` | écoute locale (le proxy pointe dessus) |
| `DOCAGENT_ADMIN_TOKEN` | généré | jeton de `/api/ai/reset` (en-tête `X-DocAgent-Admin`) |

## Si quelque chose bloque

- **`doctor` signale `terminator-120b` injoignable alors que `terminator` répond** : la règle Tailscale du port 30012 n'est pas encore active. Préviens-nous ; en attendant, le site fonctionne avec le 20b seul (sans la vérification croisée).
- **Le site tourne dans un conteneur** : le conteneur doit pouvoir joindre le réseau Tailscale de l'hôte (par exemple `network_mode: host`), sinon `doctor` ne verra aucune machine.
- **`doctor` signale une machine injoignable** : rien à faire de ton côté, c'est chez nous (machine éteinte ou en veille). Le site continue avec les autres machines. Préviens-nous.
- **Le service ne démarre pas** : `journalctl -u docagent -n 50 --no-pager` et envoie-nous la sortie.
- **La progression des analyses n'arrive qu'à la fin** : le proxy met le flux en tampon (voir étape 3).
