#!/bin/sh
# Writes .env with random secrets. Never touches an existing file.
set -eu
cd "$(dirname "$0")/.."
[ -f .env ] && exit 0
secret() { openssl rand -hex 32; }
sed -e "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(secret)/" \
    -e "s/^APP_SECRET=.*/APP_SECRET=$(secret)/" \
    -e "s/^SIPGW_PASSWORD=.*/SIPGW_PASSWORD=$(secret)/" \
    -e "s/^LIVEKIT_API_SECRET=.*/LIVEKIT_API_SECRET=$(secret)/" .env.example > .env
chmod 600 .env
echo "Created .env"
