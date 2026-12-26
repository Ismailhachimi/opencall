# Where recordings are kept

By default, on the disk of the server (`storage` volume). Nothing to do.

They can go to an S3 storage instead: Garage, which comes with OpenCall, or a provider. Greetings always stay on the disk.

## Garage, included

[Garage](https://garagehq.deuxfleurs.fr) is a small S3 server. It keeps files in its own volume, on the same server: it is **not** a second copy.

In `.env`:

```ini
COMPOSE_PROFILES=garage
S3_BUCKET=opencall
```

Then `make up`. The bucket and its key are created by themselves. With the simulator: `COMPOSE_PROFILES=sim,garage`.

If your `.env` is older than this page, add these lines first:

```bash
cat >> .env <<EOF
S3_ENDPOINT=http://opencall-garage:3900
S3_REGION=garage
S3_ACCESS_KEY_ID=GK$(openssl rand -hex 12)
S3_SECRET_ACCESS_KEY=$(openssl rand -hex 32)
EOF
```

To change the key, change **both** values: Garage refuses to start with a new secret for an old identifier. The old key stays valid until you remove it: `docker compose exec garage /garage key list`, then `key delete`.

## A provider

Create a private bucket, and a key limited to it that may read, write and delete objects. Then:

```ini
S3_BUCKET=my-recordings
S3_ENDPOINT=https://s3.example.com
S3_REGION=eu-west-1
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
```

The provider must accept the bucket name in the path (`https://host/bucket/file`). **Only Garage has been tested with OpenCall.**

Check these points at your provider:

- **Versioning: off.** With it, a deleted recording is only hidden, and the law wants it gone. The API writes an error in its log if versioning is on, when the key may read this setting. Turning it off keeps the old versions: delete them too.
- **Object lock, retention, trash, copies to another region: off**, for the same reason.
- **Encryption at rest: on.** OpenCall does not encrypt recordings itself, on the disk or in Garage: encrypt the disk of the server.
- **Public access: blocked.** Listeners go through OpenCall, which checks who they are.
- **Lifecycle: none.** OpenCall decides when to delete. A rule that deletes earlier leaves calls whose recording does not play.
- **Address in `https://`.** Otherwise voices travel in clear. Garage is only reached inside the Docker network.

## Moving existing recordings

The API does it by itself once S3 is configured. To do it now and see the result:

```bash
docker compose exec api node dist/move-recordings.js
```

It can be stopped and started again, also while the API works. A file leaves the disk only after S3 has accepted it with its checksum.

To go back to the disk, copy the bucket into the `storage` volume (the paths are the same, `recordings/...`), then empty `S3_BUCKET`. Not tried.

## When S3 does not answer

- Calls and recording go on. New recordings wait on the disk, still play, and leave when S3 is back.
- Older ones do not play (error 503).
- Deletions are remembered on the disk and carried out later.

The API log says `Recordings wait on the disk`, then `S3 accepts recordings again`. If it lasts, watch the free space.
