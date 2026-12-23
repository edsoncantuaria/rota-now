# Decisions

## Stack

| Choice                               | Why                                                                                                                                                                                                           | Not chosen                                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Cloudflare Workers + D1 + Hono       | one deployable, no server to keep, local emulation for tests                                                                                                                                                  | a Node server with PostgreSQL                                                                                |
| One Durable Object per business      | the fan-out unit is the board of a business; hibernation makes an idle board free                                                                                                                             | one object per order (boards would hold many sockets)                                                        |
| React, TypeScript and Vite in `web/` | the Command Center and Route Planner hold enough state to need typed components; Tailwind tokens carry both themes                                                                                            | plain ES modules, Next.js                                                                                    |
| Flutter for the courier              | background location with a foreground service and permission flow is covered by one maintained plugin (`geolocator`); the confirm-by-holding and map drawing are custom widgets, identical on Android and iOS | React Native / Expo: needs a native module plus a custom development build for the same background behaviour |
| PBKDF2-SHA256, 100 000 iterations    | available in Web Crypto on Workers                                                                                                                                                                            | bcrypt or Argon2 through WebAssembly                                                                         |

## Production architecture decisions

### Maps, tiles and geocoding

- **Vector maps**: MapLibre GL JS is bundled by Vite (no CDN). `MAP_STYLE_URL` and `MAP_STYLE_URL_DARK` select the light and dark styles (default OpenFreeMap `positron` and `dark`), and `pmtiles://` sources work for self-hosted archives.
- **Street routing**: OSRM through `OSRM_BASE_URL`; when it does not answer, the plan is flagged as a straight-line estimate on screen.
- **Configurable geocoding (`GEOCODE_PROVIDER`, `GEOCODE_URL`, `GEOCODE_TOKEN`, `GEOCODE_CONTACT`)**: `src/services/geocode.ts` supports Nominatim by default (identifying the deployment via `User-Agent` from `GEOCODE_CONTACT`), plus Photon and Mapbox by env. Provider failures surface visibly (`502`) rather than silently faking coordinates.
- **House numbers first**: Google Geocoding when `GOOGLE_MAPS_API_KEY` is set on the server, then the Esri World Geocoder (`ARCGIS_URL`, on by default only with the public providers), then Nominatim/Photon at street level, also under other spellings (Souza/Sousa). Answers carry `precision` (`house`, `street`, `area`) and `source`, and are kept 30 days in `geocode_cache`; guesses are not. **Terms to check before commercial use**: Esri allows storing results only for requests made with an account (`ARCGIS_API_KEY`, sent with `forStorage=true`); Google asks that its geocoding results be shown only on Google maps, and this product draws OpenStreetMap.

### Password recovery over direct SMTP

- **Direct SMTP from the Worker (`cloudflare:sockets`)**: `src/lib/smtp.ts` replaces the external relay script (`scripts/mail-relay.mjs`, removed) with a minimal SMTP client speaking `EHLO`, `STARTTLS` (port 587) or implicit TLS (port 465), and `AUTH PLAIN` using `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM`.
- **No silent fallback, no token leakage**: if SMTP is not configured or rejects delivery, `/api/auth/forgot` responds `503 email_unavailable` instead of returning a fake `200` or leaking the reset token to the browser or logs.

### Payments and signed webhooks

- **Real providers selected by env (`PAYMENT_PROVIDER`)**: `mercadopago` or `stripe`, with `DELIVERY_FEE_CENTS`, `SUBSCRIPTION_PRICE_CENTS`, and `CURRENCY`. Without a configured provider, payment routes return `503`.
- **Pix, card installments (2–12x) and partial payments**: `src/payments/service.ts` tracks approved payments per order, allows paying part of the delivery fee now and the remainder later (blocking overcharges), supports Pix and hosted card checkout with up to 12 installments, and updates real receipt amounts in history.
- **Constant-time webhook verification**: `src/payments/webhooks.ts` verifies Mercado Pago (`x-signature` HMAC-SHA256 manifest) and Stripe (`Stripe-Signature` HMAC-SHA256 over the raw body with replay tolerance) using `timingSafeEqual` before fetching provider resources or mutating order/subscription state.

### Configuration, D1 and demo seed

- **No hard-coded `database_id` in `wrangler.toml`**: `database_id` is omitted from `wrangler.toml` and documented as a deploy step (`wrangler d1 create rotanow-db`), while local dev and tests run cleanly against local D1.
- **SQLite Durable Object as the fallback database**: when `DB` (D1) is absent, `src/db/durable.ts` adapts the `DemoDatabase` object to the D1 API (`prepare`, `bind`, `all`, `first`, `run`, `raw`, `batch`, `exec`), with `batch` atomic through `transactionSync`. `DemoDatabase` applies `migrations/*.sql` once each, recorded in `_rotanow_migrations`. The public demo lives in `wrangler.demo.toml` with no D1 binding, no cron trigger and a custom domain.
- **Demo seed behind `SEED_DEMO=1`**: the first use seeds an empty database through `demo_state` (concurrency-safe claim), and the first request of a new day (America/Sao_Paulo) lazily erases and reseeds the demo business and risk events with the current clock, serialized inside `DemoDatabase` without re-running migrations. The same flag exposes the public demo flag in `/api/config`, enables `POST /api/auth/demo`, and forces SMTP and payment providers off. Without the flag none of this runs.
- **Test doubles only in tests**: SMTP, geocoding, tile, and payment provider doubles live exclusively under `test/helpers/` and `e2e/` and are never enabled by default in production code.

## Other

- Light is the default theme; dark swaps the map style together with the interface.
- The delivery code is also kept in clear text (`orders.recipient_code`) so the recipient sees it on the tracking page while the order is open. Trade-off: the tracking link is enough to read it.
- The offline queue lives in `localStorage` / `shared_preferences`: 1000 small records need no database.
- Delivery codes and invites are shown once and stored hashed.
- The device token sits in the platform keystore; it only reaches the courier's own orders.
- The fan-out is best effort: boards refetch on reconnect instead of replaying events.

## References

| Reference                                    | What was mirrored                                                                                  | Where                                         | Divergence                                                          |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------- |
| cloudflare/workers-sdk (Workers conventions) | `wrangler.toml` with assets, D1 migrations and cron; one entry exporting handlers and the DO class | `wrangler.toml`, `src/index.ts`               | tests use `getPlatformProxy` with a recorder instead of the live DO |
| cloudflare/durable-objects-template          | WebSocket hibernation API in a single class                                                        | `src/live/hub.ts`                             | the Worker posts events to the object; clients never publish        |
| maplibre/maplibre-gl-js                      | vector style, GeoJSON layers, HTML markers                                                         | `web/src/map/`                                | stop clustering is computed on the markers                          |
| flutter/samples                              | `lib/` split into screens and widgets, injected platform services for tests                        | `apps/courier/lib`                            | a single `ChangeNotifier`, no state-management package              |
| flutter/flutter                              | default analysis options and widget testing                                                        | `apps/courier/analysis_options.yaml`, `test/` | none                                                                |

## Size of the code

No `any`, `@ts-ignore`, `console.log` or TODO. Known gaps against the 300-line target:
`src/services/planning.ts`, `src/routes/courier-app.ts`, `web/src/pages/Command.tsx`,
`web/src/planner/Planner.tsx`, `web/src/command/OrderDrawer.tsx` and the three dictionaries.

## Risk routes (2026-12-22)

- **Events are their own polygons** on top of the static score of the spot, so one barricade never blocks a whole police district.
- **One `if` / `else_if` chain** in the GraphHopper model: separate `if` statements would multiply the penalties of overlapping zones.
- **A "safe" route must reach its stops.** Engines snap a point to the nearest usable road, so a blocked access street made the route end short of the destination (317 m in the check against GraphHopper 11.1). Such areas are reopened and the answer says `stop_access_through_risk`.
- **Unconfirmed reports are capped** at 0.85, below the blocking band.
- **The label layout is computed once**, in printer dots, and feeds both ZPL and preview.
- **D1 is the store of record**; the PostGIS schema is an optional external copy of the model.
