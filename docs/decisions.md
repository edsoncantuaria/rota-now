# Decisions

## Stack

| Choice                            | Why                                                                                                                                                                                                           | Not chosen                                                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Cloudflare Workers + D1 + Hono    | one deployable, no server to keep, local emulation for tests                                                                                                                                                  | a Node server with PostgreSQL                                                                                |
| One Durable Object per business   | the fan-out unit is the board of a business; hibernation makes an idle board free                                                                                                                             | one object per order (boards would hold many sockets)                                                        |
| Plain ES modules in `public/`     | six screens, no build step, the markup stays close to the approved mockup                                                                                                                                     | React or Vue                                                                                                 |
| Flutter for the courier           | background location with a foreground service and permission flow is covered by one maintained plugin (`geolocator`); the confirm-by-holding and map drawing are custom widgets, identical on Android and iOS | React Native / Expo: needs a native module plus a custom development build for the same background behaviour |
| A browser courier app as well     | lets anyone try the whole flow without installing an APK, and runs in end-to-end tests                                                                                                                        | Flutter only                                                                                                 |
| PBKDF2-SHA256, 100 000 iterations | available in Web Crypto on Workers                                                                                                                                                                            | bcrypt or Argon2 through WebAssembly                                                                         |

## Production architecture decisions

### Maps, tiles and geocoding

- **Self-hosted MapLibre GL JS**: `scripts/vendor.mjs` copies MapLibre GL JS and CSS from `node_modules/maplibre-gl` into `public/vendor/` on `postinstall` and `predev`, avoiding third-party CDNs.
- **Configurable raster tiles (`MAP_TILE_URL`, `MAP_TILE_ATTRIBUTION`)**: `public/js/live-style.js` renders raster tiles with the configured attribution when `MAP_TILE_URL` is set, keeping the floating cards and route layers intact. The OpenStreetMap tile usage policy discourages pointing heavy production traffic directly at `tile.openstreetmap.org`, so the URL is env-configured (self-hosted PMTiles/tile server or a commercial tile provider). When unset (offline dev or tests without tiles), the board falls back to the GeoJSON grid from `src/domain/city.ts`. Without WebGL, `public/js/map.js` renders SVG.
- **Configurable geocoding (`GEOCODE_PROVIDER`, `GEOCODE_URL`, `GEOCODE_TOKEN`, `GEOCODE_CONTACT`)**: `src/services/geocode.ts` supports Nominatim by default (identifying the deployment via `User-Agent` from `GEOCODE_CONTACT`), plus Photon and Mapbox by env. Provider failures surface visibly (`502`) rather than silently faking coordinates.

### Password recovery over direct SMTP

- **Direct SMTP from the Worker (`cloudflare:sockets`)**: `src/lib/smtp.ts` replaces the external relay script (`scripts/mail-relay.mjs`, removed) with a minimal SMTP client speaking `EHLO`, `STARTTLS` (port 587) or implicit TLS (port 465), and `AUTH PLAIN` using `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM`.
- **No silent fallback, no token leakage**: if SMTP is not configured or rejects delivery, `/api/auth/forgot` responds `503 email_unavailable` instead of returning a fake `200` or leaking the reset token to the browser or logs.

### Payments and signed webhooks

- **Real providers selected by env (`PAYMENT_PROVIDER`)**: `mercadopago` or `stripe`, with `DELIVERY_FEE_CENTS`, `SUBSCRIPTION_PRICE_CENTS`, and `CURRENCY`. Without a configured provider, payment routes return `503`.
- **Pix, card installments (2–12x) and partial payments**: `src/payments/service.ts` tracks approved payments per order, allows paying part of the delivery fee now and the remainder later (blocking overcharges), supports Pix and hosted card checkout with up to 12 installments, and updates real receipt amounts in history.
- **Constant-time webhook verification**: `src/payments/webhooks.ts` verifies Mercado Pago (`x-signature` HMAC-SHA256 manifest) and Stripe (`Stripe-Signature` HMAC-SHA256 over the raw body with replay tolerance) using `timingSafeEqual` before fetching provider resources or mutating order/subscription state.

### Configuration, D1 and demo seed

- **No placeholder `database_id` in `wrangler.toml`**: `database_id` is omitted from `wrangler.toml` and documented as a deploy step (`wrangler d1 create ronda-db`), while local dev and tests run cleanly against local D1.
- **Optional demo seed**: `npm run seed:demo` is an explicit local command; no demo credentials are written in the READMEs, and `.env.example` / `.dev.vars.example` contain only variable names.
- **Test doubles only in tests**: SMTP, geocoding, tile, and payment provider doubles live exclusively under `test/helpers/` and `e2e/` and are never enabled by default in production code.

## Other

- Light theme only, as in the approved mockup. A dark theme would need its own map palette.
- The offline queue lives in `localStorage` / `shared_preferences`: 1000 small records need no database.
- Delivery codes and invites are shown once and stored hashed.
- The device token sits in the platform keystore in Flutter and in `localStorage` in the
  browser app, which is weaker; the token only reaches the courier's own orders.
- The fan-out is best effort: boards refetch on reconnect instead of replaying events.

## References

| Reference                                    | What was mirrored                                                                                  | Where                                         | Divergence                                                                       |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------- |
| cloudflare/workers-sdk (Workers conventions) | `wrangler.toml` with assets, D1 migrations and cron; one entry exporting handlers and the DO class | `wrangler.toml`, `src/index.ts`               | tests use `getPlatformProxy` with a recorder instead of the live DO              |
| cloudflare/durable-objects-template          | WebSocket hibernation API in a single class                                                        | `src/live/hub.ts`                             | the Worker posts events to the object; clients never publish                     |
| maplibre/maplibre-gl-js                      | Raster tile source, GeoJSON layers, HTML markers                                                   | `public/js/live-map.js`, `live-style.js`      | markers are decorative for screen readers because the lists carry the same facts |
| flutter/samples                              | `lib/` split into screens and widgets, injected platform services for tests                        | `apps/courier/lib`                            | a single `ChangeNotifier`, no state-management package                           |
| flutter/flutter                              | default analysis options and widget testing                                                        | `apps/courier/analysis_options.yaml`, `test/` | none                                                                             |

## Size of the code

Measured with the production files only (tests excluded): every file stays under 310 lines (well below the 500-line ceiling), no `any`,
no `@ts-ignore`, no `console.log`, no TODO.

| File                                             | Before             | After         | Extracted                                                  |
| ------------------------------------------------ | ------------------ | ------------- | ---------------------------------------------------------- |
| `public/js/board/main.js` (`wire`, one function) | 99 lines           | six functions | chrome, queue, sheets, replay, map and action wiring       |
| `src/seed/demo.ts` (`insertOrder`, `seedDemo`)   | 74 and 71 lines    | under 40 each | timeline, events, movement, owner, stores, couriers        |
| `src/routes/courier-app.ts` (`/me`)              | logic in the route | 4 lines       | `src/services/courier-view.ts`                             |
| `src/payments/service.ts`                        | 511 lines          | 306 lines     | `src/payments/webhooks.ts` (webhook verification/handling) |

Known gap: the UI factories that keep their own state (`createMap`, `createDelivery`,
`createDropdown`) and a few screen handlers are still longer than the 40-line target.
