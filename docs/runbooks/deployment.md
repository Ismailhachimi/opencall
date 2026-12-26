# Deployment

**Status:** not yet run on a public server. The files are valid and the public address setting was checked locally; HTTPS and a real carrier were not. Expect to adjust.

With Dokploy, follow [dokploy.md](dokploy.md) instead.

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

Two things to keep, plus `.env`:

```bash
docker compose exec -T postgres pg_dump -U opencall -Fc opencall > opencall.dump
```

```bash
docker run --rm -v opencall_storage:/s -v "$PWD":/out alpine tar czf /out/storage.tgz -C /s .
```

## Updating

Get the new code, then `make up`. Migrations run by themselves. Restarting the API does not cut calls, but recreating LiveKit or the SIP bridge does: update when nobody is on the phone.

## Growing

One server is the V1 target. The first things to scale are the media worker (`--scale media=2` beyond 25 callers waiting) and the disk: a recorded hour takes about 60 MB.
