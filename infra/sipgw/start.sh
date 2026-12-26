#!/bin/sh
# Writes what depends on the server, then becomes Asterisk. The accounts of the carriers never pass here: the API
# sends them over HTTP and they stay in memory.
set -eu
case "${SIPGW_PASSWORD:-}" in
'') echo "Set SIPGW_PASSWORD in .env, for instance with: openssl rand -hex 32" >&2 && exit 1 ;;
*[!A-Za-z0-9]*) echo "SIPGW_PASSWORD: letters and digits only" >&2 && exit 1 ;;
esac
cd /etc/asterisk
umask 077
cat >ari.conf <<EOF
[general]
enabled = yes
[opencall]
type = user
read_only = no
password = $SIPGW_PASSWORD
EOF
# Only used to read the state of the registrations.
cat >manager.conf <<EOF
[general]
enabled = yes
bindaddr = 0.0.0.0
port = 5038
displayconnects = no
[opencall]
secret = $SIPGW_PASSWORD
write = reporting
EOF
# On a public server, carriers must read its public address in our messages, not the one of this container.
: >public.conf
if [ -n "${PUBLIC_IP:-}" ]; then
  cat >public.conf <<EOF
external_signaling_address = $PUBLIC_IP
external_signaling_port = 5070
external_media_address = $PUBLIC_IP
local_net = 10.0.0.0/8
local_net = 172.16.0.0/12
local_net = 192.168.0.0/16
EOF
fi
# Asterisk says why a carrier refused in its log only: this keeps the last answer where the API can read it.
rm -f /tmp/warnings
mkfifo /tmp/warnings
awk -f /opt/sipgw/answers.awk </tmp/warnings &
unset SIPGW_PASSWORD
exec asterisk -f -vvv
