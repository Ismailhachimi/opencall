#!/bin/sh
# Rebuilds compose.dokploy.yaml from compose.yaml. Run it (`make dokploy`) after changing compose.yaml.
set -eu
cd "$(dirname "$0")/.."
out=compose.dokploy.yaml
{
  echo "# Made by \`make dokploy\` from compose.yaml and infra/dokploy/override.yaml: do not edit."
  echo "# How to use it: docs/runbooks/dokploy.md"
  COMPOSE_PROFILES="*" docker compose --env-file /dev/null -f compose.yaml -f infra/dokploy/override.yaml \
    config --no-interpolate --no-path-resolution --no-normalize |
    # Five variables are enough: the others follow from the domain and the address of the server.
    sed -e '/^name: /d' -e '/^x-/,$d' \
      -e 's|\${SIP}|5060:5060|' -e 's|\${RTP}|10000-10200:10000-10200|' \
      -e 's|\${SIPGW}|5070:5070|' -e 's|\${SIPGW_RTP}|10300-10500:10300-10500|' \
      -e 's|\${APP_URL}|https://${DOMAIN:?set DOMAIN}|' \
      -e 's|\${SITE_ADDRESS:-:80}|:80|' \
      -e 's|\${PUBLIC_IP:-127.0.0.1}|${PUBLIC_IP:?set PUBLIC_IP}|' \
      -e 's|\${SIP_PUBLIC_IP:-}|${SIP_PUBLIC_IP:-${PUBLIC_IP}}|' \
      -e 's|\${SIP_PUBLIC_HOST:-}|${SIP_PUBLIC_IP:-${PUBLIC_IP}}:5060|' \
      -e 's|\${SIMULATOR:-false}|false|' \
      -e 's|\${TRUSTED_PROXIES:-}|10.0.0.0/8 172.16.0.0/12 192.168.0.0/16|' \
      -e 's|\${LIVEKIT_API_KEY}|opencall|g' \
      -e 's|\${POSTGRES_PASSWORD}|${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}|' \
      -e 's|\${APP_SECRET}|${APP_SECRET:?set APP_SECRET}|' \
      -e 's|\${LIVEKIT_API_SECRET}|${LIVEKIT_API_SECRET:?set LIVEKIT_API_SECRET}|'
} >"$out.tmp"
mv "$out.tmp" "$out"
echo "Wrote $out"
