# Hosting on DigitalOcean

One server runs everything: the API, Postgres and Redis in Docker, and the two
websites as plain files behind Caddy (HTTPS certificates are automatic).

| Address | What |
|---|---|
| `app.<domain>` | Worker app (web) |
| `admin.<domain>` | Admin console |
| `api.<domain>` | API, uploaded media, tracked links |

## The server needs

Docker, and Caddy with `import /etc/caddy/conf.d/*.caddy` in `/etc/caddy/Caddyfile`
(create the `conf.d` folder). The release stops at the start if either is missing.

## First time

1. In your DNS, add A records `app`, `admin` and `api` pointing to the server's IP.
   With Cloudflare, use "DNS only" (grey cloud): behind the proxy the API would
   see Cloudflare's address instead of the visitor's.
2. Create the settings file, then fill in `AUTHKEY_API_KEY` (or the WhatsApp keys):

   ```
   ssh root@<ip> 'mkdir -p /opt/partyworker && sh -s <domain>' < deploy/setup-env.sh
   ssh root@<ip> nano /opt/partyworker/.env
   ```
3. Release (below).
4. Create the state, its 33 districts and the first HQ admin. Works only on an empty database:

   ```
   ssh root@<ip> 'cd /opt/partyworker && docker compose exec api node_modules/.bin/tsx prisma/bootstrap.ts <phone> "<name>"'
   ```
   That person signs in at `admin.<domain>` and adds the rest.
   Never run `prisma/seed.ts` on the server: it is demo data.

## Release

From Git Bash on your PC, with everything committed:

```
SERVER=root@<ip> DOMAIN=<domain> sh deploy/release.sh
```

It backs up the database, applies additive database changes, starts the new
version, and returns to the previous one if the new one is not healthy.

## Go back to the previous version

```
cd /opt/partyworker
docker tag partyworker-api:previous partyworker-api:latest && docker compose up -d --wait api
ls old        # dated copies of the two websites; move one back into web/
```

## Restore a backup

This replaces the current data.

```
cd /opt/partyworker && docker compose stop api
docker compose exec -T postgres pg_restore -U party -d party_worker --clean --if-exists < /opt/backups/partyworker/<file>.dump
docker compose start api
```

Backups run nightly at 03:00 IST into `/opt/backups/partyworker` on the same
server. Copy them somewhere else as well.

## Phone app

Set `EXPO_PUBLIC_API_URL` in `apps/app/eas.json` to `https://api.<domain>` and
build a new APK/AAB. Phones with the old build keep calling the old address.
