#!/bin/sh
# Lit les secrets podman et les exporte pour l'API (surf-api). L'image alpine n'a pas bash.
set -e
# En production, un secret absent ou vide arrête le démarrage.
lire() {
  if [ -s "/run/secrets/$1" ]; then cat "/run/secrets/$1"; return 0; fi
  echo "secret manquant : $1" >&2
  [ "$NODE_ENV" != "production" ]
}
# Affectation puis export séparés : dans "export X=$(...)", set -e ne voit pas l'échec.
SURF_ADMIN_TOKEN="$(lire surf_admin_token)"
SURF_MCP_TOKEN="$(lire surf_mcp_token)"
SURF_INTERNAL_TOKEN="$(lire surf_internal_token)"
SURF_ADMIN_PASSWORD="$(lire surf_admin_password)"
export SURF_ADMIN_TOKEN SURF_MCP_TOKEN SURF_INTERNAL_TOKEN SURF_ADMIN_PASSWORD
exec "$@"
