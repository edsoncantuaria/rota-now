# Risk services (optional)

The application stores zones, events, detours and audit records in D1 (`migrations/0005_risk.sql`)
and needs nothing from this folder. It is for operators who want the same model in PostGIS or a
self-hosted routing engine that weighs risk areas.

| File                 | Content                                                                 |
| -------------------- | ----------------------------------------------------------------------- |
| `schema.sql`         | PostGIS tables, GiST indexes, event expiry, immutable audit             |
| `check.sql`          | Smoke test with inserts, intersection queries and the expected refusals |
| `graphhopper.yml`    | GraphHopper 11 server with `car`, `truck` and `bike` profiles           |
| `docker-compose.yml` | Both services, bound to `127.0.0.1`                                     |

The Worker does not connect to PostGIS; loading it is up to the operator.

## Start

```sh
mkdir -p data
curl -L -o data/graphhopper-web-11.1.jar \
  https://repo1.maven.org/maven2/com/graphhopper/graphhopper-web/11.1/graphhopper-web-11.1.jar
# Any OpenStreetMap extract of the service area, saved as data/rio.osm.pbf. For Rio de Janeiro:
curl -L -o data/rio.osm.pbf https://download.bbbike.org/osm/bbbike/RiodeJaneiro/RiodeJaneiro.osm.pbf
POSTGRES_PASSWORD=... docker compose up -d
```

Then point the application at the engine with `GRAPHHOPPER_URL=http://<host>:8989`. A Worker
running on Cloudflare can only reach a public address.

Map data © OpenStreetMap contributors (ODbL).

## Check the schema

On an empty, disposable database:

```sh
docker compose exec -T postgis psql -U postgres -d risk < check.sql
```

The statements announced as "must fail" print errors on purpose.
