# RotaNow on a VPS

The same Worker bundle and web app as on Cloudflare, served by Miniflare (workerd) on Node in one
container. The database is the SQLite Durable Object (`DEMO_DB` binding, the name of the class), kept
in the `edsondev-rotanow-data` volume. Migrations apply themselves on the first request.

Production accounts are real: nothing is seeded unless `SEED_DEMO=1` is set on purpose. **With
`SEED_DEMO=1` the demo data is reset every day**, so never set it on an instance that holds real work.

## Deploy

```sh
docker network inspect sbw_internal >/dev/null   # must exist
cp infra/vps/.env.example infra/vps/.env          # fill in APP_URL and what applies
docker compose -f infra/vps/compose.yml build
docker compose -f infra/vps/compose.yml up -d
docker inspect -f '{{.State.Health.Status}}' edsondev-rotanow
```

The container publishes no port. Point the reverse proxy or tunnel on `sbw_internal` at
`http://edsondev-rotanow:3000`. TLS ends there; `APP_URL` must be the public `https://` address
(cookies, the origin check and e-mail links depend on it). WebSocket upgrade must be forwarded.

The login rate limit identifies clients by `cf-connecting-ip`. Cloudflare Tunnel sends it; another
proxy must set it (and overwrite whatever the client sent), or every client shares one limit.

## Differences from Cloudflare

- No IP geolocation, so the GPS check that compares the phone with the network location stays off.
  Mock location and impossible speed are still checked.
- Scheduled jobs (risk data, webhook retries, retention) run from timers in `server.mjs`.
- One process and one copy of the data: no replicas.

## Backup and restore

The data is SQLite files under `/data`. Stop the container first so the copy is consistent.

```sh
docker compose -f infra/vps/compose.yml stop
docker run --rm -v edsondev-rotanow-data:/data -v "$PWD":/backup debian:bookworm-slim \
  tar -czf /backup/rotanow-data-$(date +%F).tar.gz -C /data .
docker compose -f infra/vps/compose.yml start
```

Restore into an empty volume with the container stopped:

```sh
docker run --rm -v edsondev-rotanow-data:/data -v "$PWD":/backup debian:bookworm-slim \
  sh -c 'find /data -mindepth 1 -delete && tar -xzf /backup/FILE.tar.gz -C /data && chown -R 1000:1000 /data'
```

The second command erases what is in the volume: take a backup of it first.

## Rollback

Tag the running image before building a new one:

```sh
docker tag edsondev/rotanow:latest edsondev/rotanow:previous
# after a bad release:
docker tag edsondev/rotanow:previous edsondev/rotanow:latest
docker compose -f infra/vps/compose.yml up -d --no-build
```

Migrations only add tables and columns, so the previous image still runs on the newer data. Check
this again for any future migration that renames or drops something.
