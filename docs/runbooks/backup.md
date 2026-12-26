# Backup and restore

**Status:** done once on 2026-12-26, on a throwaway stack with Garage and 601 recordings: volumes deleted, then restored with these commands. Sign-in worked and every recording was identical. That stack had no LiveKit and no web pages, so no call was made after the restore. Not tried on a second machine.

## What to keep

| What                                         | Where            | Without it                                             |
| -------------------------------------------- | ---------------- | ------------------------------------------------------ |
| Accounts, calls, contacts                    | Postgres         | Nothing is left                                        |
| Greetings, recordings that are not in S3     | `storage` volume | They are lost                                          |
| Recordings, if you use Garage                | `garage` volume  | They are lost                                          |
| `APP_SECRET`, the S3 key, the other settings | `.env`           | Carriers must be connected again, Garage does not open |

Redis needs no backup. Keep `.env` in a password manager, **not next to the backup**: together they open your carrier account.

With an S3 provider, copy the bucket with its own tools.

## Backup

In this order, so that a recording moving from the disk to Garage in the meantime is in one of the copies.

```bash
mkdir -p backup && chmod 700 backup
docker compose exec -T postgres pg_dump -U opencall -Fc opencall > backup/opencall.dump
docker run --rm -v opencall_storage:/s:ro -v "$PWD/backup":/out alpine tar czf /out/storage.tgz -C /s --exclude ./tmp .
```

With Garage, also this. While it is stopped, older recordings do not play and new ones wait on the disk.

```bash
docker compose stop garage
docker run --rm -v opencall_garage:/s:ro -v "$PWD/backup":/out alpine tar czf /out/garage.tgz -C /s .
docker compose start garage
```

Then send `backup/` to another machine, encrypted. With Dokploy the volumes have another prefix: `docker volume ls`.

## Restore

On an empty server, with the same version of the code and your `.env`. Never over a running OpenCall.

```bash
docker compose up --no-start --build
docker run --rm -v opencall_storage:/s -v "$PWD/backup":/in:ro alpine tar xzf /in/storage.tgz -C /s
docker compose up -d --wait postgres
docker compose exec -T postgres pg_restore -U opencall -d opencall --exit-on-error < backup/opencall.dump
```

With Garage, before starting:

```bash
docker run --rm -v opencall_garage:/s -v "$PWD/backup":/in:ro alpine tar xzf /in/garage.tgz -C /s
```

Then `make up`, sign in, play a recording and a greeting, and make a test call.

## Backups and the law

- A backup still holds recordings deleted since. Delete backups after a short time, 30 days for instance.
- The customers erased since the backup must be erased again. OpenCall does it at its first start, from `erasures.jsonl` in the `storage` volume. Restoring that volume brings back an old list. So copy this small file elsewhere every day, it holds no phone number, and put it back before `make up`:

```bash
docker compose cp api:/storage/erasures.jsonl backup/
```

- What expired since the backup is deleted at the first start.
