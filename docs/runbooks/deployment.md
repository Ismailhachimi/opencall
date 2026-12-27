# Deployment

**Status:** not yet run on a public server. The files are valid and the public address setting was checked locally; HTTPS and a real carrier were not. Expect to adjust.

With Dokploy, follow [dokploy.md](dokploy.md) instead. For your team only, behind a VPN: [vpn.md](vpn.md).

## You need

- A Linux server with a public IP, Docker, and 2 cores and 4 GB of memory to start
- A domain name pointing to it

Measured use of the whole stack when idle: about 1.6 GB of memory, 1 GB of it for the voice that reads greetings. Then per recorded call: about 0.06 core and 25 MB.

## Steps

1. Copy the project to the server, then create the settings:

   ```bash
   make env
   ```

2. Edit `.env`:

   ```ini
   APP_URL=https://calls.example.com
   SITE_ADDRESS=calls.example.com
   HTTP_PORT=80
   HTTPS_PORT=443
   PUBLIC_IP=203.0.113.10
   SIP_PUBLIC_IP=203.0.113.10
   SIP_PUBLIC_HOST=calls.example.com:5060
   COMPOSE_FILE=compose.yaml:compose.prod.yaml
   COMPOSE_PROFILES=
   SIMULATOR=false
   ```

3. Open the ports listed in [media.md](../architecture/media.md#ports). Limit 5060 to your carrier.

   Docker opens published ports by itself and goes around `ufw`. Use the firewall of your hosting provider.

4. Start:

   ```bash
   make up
   ```

5. Create your account **at once**: the first one becomes the owner. Then [connect your carrier](carriers.md).

## Backups

Do them from the first day: [backup.md](backup.md).

## Updating

Get the new code, then `make up`. Migrations run by themselves. Make a [backup](backup.md) before. Restarting the API does not cut calls, but recreating LiveKit or the SIP bridge does: update when nobody is on the phone.

**From a version without "Recording and privacy" in the settings:** old recordings and calls were kept for ever, and now have an age. Nothing is deleted for its age during the 30 days after the update. In that time, open Settings > Recording and privacy, choose how long to keep each thing (180 days at most for recordings), and download what you must keep longer. Saving the periods applies them within the hour. The page shows the date.

## Growing

One server is the V1 target. The first things to scale are the media worker (`--scale media=2` beyond 25 callers waiting) and the disk: a recorded hour takes about 60 MB. Recordings can go to another storage: [storage.md](storage.md).
