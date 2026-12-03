#!/usr/bin/env bash
# Partie serveur du déploiement (lancée par deploy/deploy.sh via ssh -t, pour que sudo puisse demander le mot de passe).
#   bash ~/docagent/deploy/remote-install.sh docagent [--install]
set -euo pipefail
DIR="$HOME/${1:-docagent}"; INSTALL="${2:-}"
cd "$DIR"
command -v node >/dev/null || { echo "✖ Node n'est pas installé sur le serveur (il faut Node 22 ou plus)."; exit 1; }
MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$MAJOR" -ge 22 ] || { echo "✖ Node $MAJOR trop ancien (il faut 22 ou plus)."; exit 1; }
npm ci --omit=dev --silent
if [ ! -f .env ]; then
  cp .env.serveur.example .env
  TOKEN=$(node -e 'console.log(require("crypto").randomBytes(24).toString("base64url"))')
  sed -i "s/^DOCAGENT_ADMIN_TOKEN=.*/DOCAGENT_ADMIN_TOKEN=$TOKEN/" .env
  echo "  .env créé depuis .env.serveur.example (jeton d'administration généré, voir ~/$1/.env)"
fi
if [ "$INSTALL" = "--install" ]; then
  sed -e "s#__USER__#$(id -un)#" -e "s#__DIR__#$DIR#g" -e "s#__NODE__#$(command -v node)#" deploy/docagent.service \
    | sudo tee /etc/systemd/system/docagent.service >/dev/null
  sudo systemctl daemon-reload
  sudo systemctl enable docagent >/dev/null
  echo "  service systemd installé"
fi
if systemctl list-unit-files docagent.service >/dev/null 2>&1 && systemctl cat docagent >/dev/null 2>&1; then
  sudo systemctl restart docagent
  sleep 2
  systemctl is-active --quiet docagent && echo "  service docagent : actif" || { echo "✖ le service ne démarre pas :"; sudo journalctl -u docagent -n 30 --no-pager; exit 1; }
else
  echo "  (pas de service systemd : relancer avec --install, ou lancer à la main : npm start)"
fi
echo "→ Vérification des modèles"
npm run --silent doctor
