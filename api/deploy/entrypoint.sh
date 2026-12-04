#!/bin/sh
# Lit les secrets podman et les exporte pour DocAgent. L'image alpine n'a pas bash.
set -e
# En production, un secret absent ou vide arrête le démarrage.
lire() {
  if [ -s "/run/secrets/$1" ]; then cat "/run/secrets/$1"; return 0; fi
  echo "secret manquant : $1" >&2
  [ "$NODE_ENV" != "production" ]
}
# Affectation puis export séparés : dans "export X=$(...)", set -e ne voit pas l'échec.
DOCAGENT_ADMIN_TOKEN="$(lire surf_admin_token)"
DOCAGENT_MCP_TOKEN="$(lire surf_mcp_token)"
DOCAGENT_INTERNAL_TOKEN="$(lire surf_internal_token)"
export DOCAGENT_ADMIN_TOKEN DOCAGENT_MCP_TOKEN DOCAGENT_INTERNAL_TOKEN
exec "$@"
