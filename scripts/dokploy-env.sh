#!/bin/sh
# Prints the settings to paste in Dokploy, with new random secrets. Keep a copy: APP_SECRET cannot be replaced.
set -eu
secret() { openssl rand -hex 32; }
cat <<EOF
DOMAIN=${1:-calls.example.com}
PUBLIC_IP=${2:-203.0.113.10}
POSTGRES_PASSWORD=$(secret)
APP_SECRET=$(secret)
LIVEKIT_API_SECRET=$(secret)
SIPGW_PASSWORD=$(secret)
COMPOSE_PROFILES=
OPEN_SIGNUP=false
SMTP_URL=
EMAIL_FROM=
MANAGED_TWILIO_ACCOUNT_SID=
MANAGED_TWILIO_AUTH_TOKEN=
MANAGED_COUNTRIES=FR
MANAGED_NUMBERS=1
MANAGED_MINUTES=100
MANAGED_MAX_WORKSPACES=10
EOF
