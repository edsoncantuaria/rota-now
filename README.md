<div align="center">

<img src="web/public/favicon.svg" alt="RotaNow" width="72">

# RotaNow

**Drivers, hubs and loads on one live map.**

[English](README.md) · [Português](README.pt-BR.md) · [Español](README.es.md)

![License MIT](https://img.shields.io/badge/license-MIT-black)

[Live demo](https://rotanow.edsondev.com.br) · [RotaNow Driver APK](https://downloads.edsondev.com.br/rotanow.apk)

</div>

![Command Center](docs/prints/02-dispatch-map-light.png)

Logistics and distribution management: fleet dispatch on a live vector map, street-level routes, hub and driver fittings, manifests with pickup and delivery windows, public tracking, proof of delivery and a driver app.

## What it does

- **Command Center.** Full-screen MapLibre map with live driver positions over WebSocket, clustered stops, routes along real streets, geofence rings, SLA exceptions, command palette (Ctrl/Cmd+K) and on-demand drawers.
- **Route Planner.** Pickup → delivery pairs and single stops, return to A or end at B, ready times, deadlines and stop duration, infeasible windows named, saved plans sent to the driver app.
- **Public tracking.** One link per order: live position, ETA, stops away, timeline and the delivery code. No sign-in.
- **Proof of delivery.** Real camera or gallery photo, signature, 4-digit PIN, recipient, GPS and time; locked after three wrong codes.
- **Operation.** Hubs and pickup windows, team roles (admin, dispatcher, viewer), CSV/JSON import and export, history, Pix and card charges (Mercado Pago or Stripe).
- **Languages and themes.** English, Português (Brasil), Español; light and dark, with the map in sync.
- **Fleet in motion.** Speed and direction per vehicle (or stopped, unknown, out of signal), and one-driver follow on the map.
- **Closing the loop.** Failed deliveries with a reason and rescheduling, a punctuality and utilization report per driver with CSV, and signed outbound webhooks.
- **The driver decides.** Changes to a route already under way are proposed to the driver, who accepts or declines; the map can show a single driver.

## Quickstart

Node 22 or newer. The map (OpenFreeMap) and street routing (OSRM) are public services by default, so a network connection is needed to see them.

```sh
npm ci
npm run db:migrate:local
npm run seed:demo
npm run dev
```

Open <http://localhost:8861>. The seed command prints the demo credentials in the terminal only. `npm run dev:web` starts the front end with hot reload on port 8870, proxying the API.

## Risk routes, places and labels

- **Lower-risk route against fastest route** in the planner and in each load: time with traffic (an estimate by time of day), distance, highest score, avoided zones and an audit key. A stop inside a critical zone raises an alert, asks for dispatcher approval and suggests a pickup point outside it. The answer states its coverage, the last live reading and nearby speed cameras, and never calls a route safe where there is no data.
- **Risk layer** from public data (ISP-RJ statistics, Data.Rio limits), zones drawn by the dispatcher and live events. The score is an operating heuristic, not a safety guarantee.
- **Driver detours** with category and reason reach dispatch as alerts and feed the next routes.
- **Flexible pickup:** a saved store, depot or fixed point, or a one-off customer or supplier address.
- **Zebra labels** (100×150 and 100×50 mm) with preview, USB (WebUSB), system or network printing, A4 sheets to cut out, and printing from the driver app.

Details: [risk API](docs/risk-api.md), [labels](docs/labels.md), [optional PostGIS and GraphHopper](infra/risk-postgis/README.md).

## Screenshots

|                                                    |                                                                                                                                                          |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![landing](docs/prints/01-landing.png)             | ![dispatch-map-dark](docs/prints/03-dispatch-map-dark.png)                                                                                               |
| ![route-planner](docs/prints/07-route-planner.png) | ![order-pod-chat](docs/prints/04-order-pod-chat.png)                                                                                                     |
| ![risk routes](docs/prints/risk-routes.png)        | ![label with company logo](docs/prints/zebra-label-logo.png)                                                                                             |
| ![qr-pairing](docs/prints/05-qr-pairing.png)       | <img src="docs/prints/06-public-tracking-mobile.png" alt="tracking" width="195"> <img src="docs/prints/08-dispatch-mobile.png" alt="mobile" width="195"> |

### RotaNow Driver

|                                                                 |                                                                             |
| --------------------------------------------------------------- | --------------------------------------------------------------------------- |
| ![RotaNow Driver: Label scan](docs/prints/app-bipar.png)        | ![RotaNow Driver: Active route](docs/prints/app-route.png)                  |
| ![RotaNow Driver: Risk routes](docs/prints/app-rotas-risco.png) | ![RotaNow Driver: Detour categories](docs/prints/app-desvio-categorias.png) |

## How to test

The same commands as CI. Tests need no secret and no network: map style and tiles, street routing, geocoding, SMTP and payments are local doubles.

```sh
npm ci
npm run check
npm run format:check
npm test
npm run build
npx playwright install chromium
npm run test:e2e
cd apps/courier && flutter pub get && flutter analyze && flutter test
```

With the server running on a freshly seeded database, `npm run screenshots` rewrites `docs/prints/`.

## Configuration

Copy `.dev.vars.example` to `.dev.vars` for local development. In production, plain values go in `[vars]` of `wrangler.toml` and secrets through `npx wrangler secret put NAME`.

| Variable                                                                                            | Purpose                                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_URL`                                                                                           | Public address, used in reset links and provider return URLs                                                                                                                                                      |
| `MAP_STYLE_URL`, `MAP_STYLE_URL_DARK`                                                               | MapLibre style JSON for light and dark (may use `pmtiles://`); default OpenFreeMap                                                                                                                                |
| `COURIER_APP_URL`                                                                                   | Download link of the courier app shown on the landing page                                                                                                                                                        |
| `OSRM_BASE_URL`, `VROOM_BASE_URL`                                                                   | Street routing service (default: the public OSRM demo server, not meant for production load) and optional VROOM solver                                                                                            |
| `GEOCODE_PROVIDER`, `GEOCODE_URL`, `GEOCODE_TOKEN`, `GEOCODE_CONTACT`                               | Address search: `nominatim`, `photon` or `mapbox`, and a contact required by public providers                                                                                                                     |
| `GOOGLE_MAPS_API_KEY`, `ARCGIS_API_KEY`                                                             | Optional, server side: house-number search through Google first; Esri account token (see docs/decisions.md for the terms)                                                                                         |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`                                     | Password reset e-mail                                                                                                                                                                                             |
| `PAYMENT_PROVIDER`                                                                                  | `mercadopago` or `stripe` with their keys; see `.dev.vars.example`                                                                                                                                                |
| `DELIVERY_FEE_CENTS`, `SUBSCRIPTION_PRICE_CENTS`, `CURRENCY`                                        | Fees in cents; 0 disables                                                                                                                                                                                         |
| `GRAPHHOPPER_URL`, `VALHALLA_BASE_URL`, `FOGO_CRUZADO_*`, `FOGOCRUZADO_*`, `OPENROUTER_*`, `RISK_*` | Risk routes; see [risk API](docs/risk-api.md)                                                                                                                                                                     |
| `POSITION_RETENTION_DAYS`, `AUTH_LIMITS_MAX`, `COURIER_STOPPED_MINUTES`                             | Route retention, login rate limit, minutes before a silent courier raises an exception                                                                                                                            |
| `SEED_DEMO`                                                                                         | `1` on the public demo: seeds an empty database, resets it on the first request of a new day (America/Sao_Paulo), shows the demo sign-in and blocks mail, charges and demo account changes; leave unset elsewhere |

## Deploying

D1 deployment:

```sh
# 1. create the database and paste its id into wrangler.toml
npx wrangler d1 create rotanow-db
# 2. apply the schema
npx wrangler d1 migrations apply rotanow-db --remote
# 3. build the web app and publish
npm run build:web && npx wrangler deploy
```

Public demo (no D1: the SQLite Durable Object applies `migrations/*.sql` on first use and resets the seed on the first request of each new day in America/Sao_Paulo):

```sh
npm run build:web && npx wrangler deploy -c wrangler.demo.toml
```

## Layout

|                 |                                                                     |
| --------------- | ------------------------------------------------------------------- |
| `web/`          | Web app: React, TypeScript, Vite, Tailwind, MapLibre GL JS          |
| `src/`          | Worker: Hono routes, services, domain rules, LiveHub Durable Object |
| `apps/courier/` | Flutter courier app                                                 |
| `migrations/`   | D1 schema                                                           |
| `test/`, `e2e/` | Vitest and Playwright                                               |

## Known limits

- The delivery code is stored in clear text in the database so the tracking page can show it; anyone holding the tracking link of an open order can read it.
- The courier app is Android; the iOS build has not been compiled or run.
- Public OSRM, Nominatim and OpenFreeMap have usage limits; host or contract your own for real volume.

## Documentation

[openapi.yaml](openapi.yaml) · [protocol](docs/protocol.md) · [privacy](docs/privacy.md) · [decisions](docs/decisions.md) · [courier app](apps/courier/README.md) · [CONTRIBUTING](CONTRIBUTING.md) · [SECURITY](SECURITY.md) · [CHANGELOG](CHANGELOG.md)

MIT. Plus Jakarta Sans, Inter and JetBrains Mono are under the SIL Open Font License; MapLibre GL JS is BSD-3-Clause; Lucide icons are ISC.
