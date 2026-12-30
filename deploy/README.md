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

```
DOMAIN=<domain> MYTRS_KEY_FILE=<key.properties> sh deploy/android.sh
```

This makes the signed file for Google Play, `apps/app/build/myTRS.aab`. The key is
never in this repo. Raise `versionCode` in `apps/app/android/app/build.gradle` and
`apps/app/app.json` for every upload. Phones with an old build keep calling the old
address. `apps/app/eas.json` has its own copy of the address for EAS builds.

## Google Play forms

The live server must answer before Google reviews the app.

| Form | Answer |
| --- | --- |
| Privacy policy | `https://api.<domain>/privacy` |
| Delete account | `https://api.<domain>/delete-account`, and in the app: Profile, Delete my account |
| Sign in details | `STORE_REVIEW_PHONE` and `STORE_REVIEW_CODE` from the server `.env`. First add that number as a worker |
| Target audience | 18 and over |
| Ads, government, financial, health | No |

Data safety: data is encrypted on the way, people can ask for deletion, and nothing is
sold. Collected and linked to the person: name, phone number, photo, photos and
videos, precise location (optional, only while the app is in use), app activity,
purchase history (membership), device ID (notifications), social account names,
and the notes, visits and complaints people write. Voter records also hold address,
religion, caste and political opinion, so declare race and ethnicity, and political
or religious beliefs. Check these against the privacy page whenever either changes.

## Updates without a new store release (OTA)

Screens, texts and app logic can be sent straight to phones:

```
DOMAIN=<domain> sh deploy/ota.sh "what changed"
```

A phone downloads the update when the app opens and shows it the next time it opens.

A new store build is still needed after changing anything native: a new native
package, a permission, the icon or the Expo version. In that case also raise
`runtimeVersion` in `apps/app/app.json` **and** `expo_runtime_version` in
`apps/app/android/app/src/main/res/values/strings.xml` to the same new value, so
old apps never receive an update they cannot run.
