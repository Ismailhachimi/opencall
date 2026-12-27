#!/bin/sh
# On the server, as root: closes the ports of OpenCall to the internet, except to the carrier. Docker goes around ufw,
# so the rules live in DOCKER-USER. Can be run again. How and why: docs/runbooks/vpn.md
set -eu
WAN=$(ip route show default | awk '{print $5; exit}')
# Who may reach the telephone ports. Twilio by default, the same list as in apps/api/src/telephony/twilio.ts:
# https://www.twilio.com/docs/sip-trunking/ip-addresses. Empty (SIGNALLING= SOUND=): nobody.
SIGNALLING="${SIGNALLING-54.172.60.0/30 54.244.51.0/30 54.171.127.192/30 35.156.191.128/30 54.65.63.192/30 54.169.127.128/30 54.252.254.64/30 177.71.206.192/30}"
SOUND="${SOUND-168.86.128.0/18}"
[ -n "$WAN" ] || { echo "No default route: which interface faces the internet?" >&2; exit 1; }

for ipt in iptables ip6tables; do
  $ipt -N OPENCALL 2>/dev/null || $ipt -F OPENCALL
  $ipt -N DOCKER-USER 2>/dev/null || true
  # NEW: only what comes to us. The answers to our own calls may use the same numbers of ports.
  $ipt -C DOCKER-USER -i "$WAN" -m conntrack --ctstate NEW -j OPENCALL 2>/dev/null ||
    $ipt -I DOCKER-USER -i "$WAN" -m conntrack --ctstate NEW -j OPENCALL
done
for net in $SIGNALLING; do
  iptables -A OPENCALL -s "$net" -p tcp -m conntrack --ctorigdstport 5060 -j RETURN
  iptables -A OPENCALL -s "$net" -p udp -m conntrack --ctorigdstport 5060 -j RETURN
done
for net in $SOUND; do
  iptables -A OPENCALL -s "$net" -p udp -m conntrack --ctorigdstport 10000:10200 -j RETURN
done
for ipt in iptables ip6tables; do
  for port in 5060 7881; do $ipt -A OPENCALL -p tcp -m conntrack --ctorigdstport $port -j DROP; done
  for port in 5060 5070 7882 10000:10200 10300:10500; do
    $ipt -A OPENCALL -p udp -m conntrack --ctorigdstport $port -j DROP
  done
done
