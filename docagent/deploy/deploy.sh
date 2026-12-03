#!/usr/bin/env bash
# Déploie DocAgent sur le serveur, depuis la machine de développement.
#   deploy/deploy.sh utilisateur@100.83.218.10            → copie, installe, redémarre, vérifie
#   deploy/deploy.sh utilisateur@100.83.218.10 --install  → la première fois : installe aussi le service systemd (sudo)
# Sur le serveur, le projet va dans ~/docagent. Le .env du serveur n'est jamais écrasé.
set -euo pipefail
TARGET="${1:?usage : deploy/deploy.sh utilisateur@serveur [--install]}"
INSTALL="${2:-}"
DIR_REMOTE="docagent"
cd "$(dirname "$0")/.."

echo "→ Tests locaux"
npm test --silent >/dev/null || { echo "✖ Les tests échouent : déploiement annulé."; exit 1; }

echo "→ Copie vers $TARGET:~/$DIR_REMOTE"
rsync -az --delete \
  --exclude node_modules --exclude .env --exclude 'bench/results' --exclude '.git' --exclude '*.log' \
  ./ "$TARGET:$DIR_REMOTE/"

echo "→ Installation sur le serveur"
ssh -t "$TARGET" "bash \$HOME/$DIR_REMOTE/deploy/remote-install.sh $DIR_REMOTE $INSTALL"
echo "✔ Déployé."
