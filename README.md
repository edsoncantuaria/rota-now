<a id="readme-top"></a>

<div align="center">

<img src="public/logo.svg" alt="Rodek logo" width="160">

<h1>Rodek</h1>

**Dispatch on the map, deliver at the door.**

A live dispatch board and a courier app for small delivery operations, one dispatcher and a handful of couriers.

[Quickstart](#quickstart) · [What it is](#what) · [How to test](#tests) · [License](LICENSE)

[English](README.md) · [Português](README.pt-BR.md) · [Español](README.es.md)

[![CI](https://github.com/edsoncantuaria/rodek/actions/workflows/ci.yml/badge.svg)](.github/workflows/ci.yml)
![License MIT](https://img.shields.io/badge/license-MIT-black)

</div>

> [!IMPORTANT]
> Production-ready dispatch board and courier app. The scenes in the screenshots below are illustrative: sample data is fictional.

<p align="center"><img src="docs/assets/preview.gif" alt="Assigning a courier on the live board, then the delivery history" width="760"></p>

Documentation: [openapi.yaml](openapi.yaml) · [protocol](docs/protocol.md) · [privacy](docs/privacy.md) · [decisions](docs/decisions.md) · [product](docs/produto.md) · [courier app](apps/courier/README.md)

<a id="what"></a>

## What it is

Dispatch sees the queue and every courier on a MapLibre map, assigns orders and follows them over a WebSocket. The courier accepts clear location rules, confirms pickup, and closes the delivery with the 4-digit code the customer has. Positions recorded without signal wait in a queue on the phone and are sent later without duplicates.

Deliveries are charged for real through Mercado Pago or Stripe (Pix or card in up to 12 installments, full or partial payment), the map draws OpenStreetMap-compatible raster tiles from the source you configure, and the delivery address is looked up through a geocoding provider (Nominatim by default).

The backend is a Cloudflare Worker (Hono) with D1 and one Durable Object per business. The courier app is written in Flutter, with a browser version at `/app.html` for trying it out.

## What it is not

- No route optimisation: the planned route is the simple L-shaped line between pickup and drop-off.
- One dispatcher user per business, no roles.
- The iOS build has not been compiled or run on a device; battery use has not been measured.

<a id="quickstart"></a>

## Quickstart

Requires Node 22 or newer. No account, key or network beyond installing packages.

```sh
npm ci
npm run db:migrate:local
npm run dev
```

Open <http://localhost:8861> and create your operation's account on the sign-in screen. Optional, for a guided look: `npm run seed:demo` (with the dev server stopped) fills the local database with a fictional business; the command prints its credentials only in your terminal.

## Features

| You can check                    | How                                                                   |
| -------------------------------- | --------------------------------------------------------------------- |
| The board updates without reload | confirm a pickup in the courier app and watch the order change        |
| Offline queue                    | turn the network off in the courier tab, move, turn it back on        |
| Code-confirmed delivery          | type a wrong code: attempts are counted and the third locks the order |
| Data portability                 | account menu → export; history → CSV                                  |
| Interface in EN, PT-BR and ES    | account menu on the board                                             |

## What it validates

| Rule                                                                                                                               | Test                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Sign-up fields, password of at least 8 characters, single-use reset link, login rate limit                                         | [auth.test.ts](test/integration/auth.test.ts)         |
| Reset mail over SMTP, and never a token in the response                                                                            | [mail.test.ts](test/integration/mail.test.ts)         |
| Order fields and Brazilian phone, reassignment conflict, 3 code attempts, points outside the pickup–delivery window and duplicates | [delivery.test.ts](test/integration/delivery.test.ts) |
| Destination from the address search, provider dialects, visible provider failure                                                   | [geocode.test.ts](test/integration/geocode.test.ts)   |
| Pix and card charges, partial payments, signed webhooks (Mercado Pago and Stripe), subscription                                    | [payments.test.ts](test/integration/payments.test.ts) |
| Tenant isolation, CSV formula injection, export without hashes, password to delete, retention                                      | [account.test.ts](test/integration/account.test.ts)   |
| Order state machine, ETA, candidate ranking                                                                                        | [domain.test.ts](test/unit/domain.test.ts)            |
| Client queue, geometry and the map style with and without tiles                                                                    | [client.test.ts](test/unit/client.test.ts)            |
| Full journey in a real browser, live updates included                                                                              | [delivery.spec.ts](e2e/delivery.spec.ts)              |
| Password recovery by e-mail and account removal                                                                                    | [account.spec.ts](e2e/account.spec.ts)                |
| Sign-up, orders, courier round and payment at 390–1440 px                                                                          | [widths.spec.ts](e2e/widths.spec.ts)                  |
| Real tiles with attribution on the board                                                                                           | [tiles.spec.ts](e2e/tiles.spec.ts)                    |
| No overflow or serious accessibility violation at 390, 768, 1366 and 1440 px                                                       | [quality.spec.ts](e2e/quality.spec.ts)                |
| Every route documented in OpenAPI                                                                                                  | [contract.test.ts](test/integration/contract.test.ts) |

## Screenshots

|         | English                                                              | Português                                                                  | Español                                                              |
| ------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Landing | ![Landing page, English](docs/assets/landing-en.png)                 | ![Landing page, Portuguese](docs/assets/landing-pt-BR.png)                 | ![Landing page, Spanish](docs/assets/landing-es.png)                 |
| Board   | ![Live dispatch board, English](docs/assets/board-en.png)            | ![Live dispatch board, Portuguese](docs/assets/board-pt-BR.png)            | ![Live dispatch board, Spanish](docs/assets/board-es.png)            |
| History | ![Delivery history and receipt, English](docs/assets/history-en.png) | ![Delivery history and receipt, Portuguese](docs/assets/history-pt-BR.png) | ![Delivery history and receipt, Spanish](docs/assets/history-es.png) |
| Courier | ![Courier app on the way, English](docs/assets/courier-en.png)       | ![Courier app on the way, Portuguese](docs/assets/courier-pt-BR.png)       | ![Courier app on the way, Spanish](docs/assets/courier-es.png)       |

<a id="tests"></a>

## How to test

The same commands as [CI](.github/workflows/ci.yml). Nothing needs a secret: e-mail, geocoding, map tiles and the payment providers are local doubles that only exist for the tests.

```sh
npm ci
npm run check
npm test
npx playwright install chromium
npm run test:e2e
cd apps/courier && flutter pub get && flutter analyze && flutter test
```

`npm run screenshots` writes every screen at the four widths to `capturas/`. `npm run media` regenerates the images above (needs ffmpeg).

<a id="configuration"></a>

## Configuration

Copy `.dev.vars.example` to `.dev.vars` for `wrangler dev` (git-ignored). In production, non-secret values go in `[vars]` of `wrangler.toml` and secrets go in `wrangler secret put <NAME>`. Only the variable names are committed.

| Variable                       | What it does                                                                                                                        | How to get the value                                                                                                                                                                                                                                                                                         |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `APP_URL`                      | Public address, used in reset links, sitemap and provider back-urls                                                                 | Your deployment URL, e.g. `https://rodek.example.com`                                                                                                                                                                                                                                                        |
| `POSITION_RETENTION_DAYS`      | Days a route is kept (default 90)                                                                                                   | Your privacy decision                                                                                                                                                                                                                                                                                        |
| `AUTH_LIMITS_MAX`              | Attempts per window on login/register/forgot (default 5). Raise it behind a shared NAT                                              | Ops decision                                                                                                                                                                                                                                                                                                 |
| `MAP_TILE_URL`                 | Raster tiles under the pins, `{z}/{x}/{y}` template. Without it the board draws its own city (offline dev)                          | [OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/) forbids heavy production use of tile.openstreetmap.org: self-host (e.g. [PMTiles](https://protomaps.com/pages/pmtiles) or a tile server) or pick a paid provider that allows your traffic; put the template URL here |
| `MAP_TILE_ATTRIBUTION`         | Attribution shown with the tiles (default `© OpenStreetMap contributors`)                                                           | Whatever your tile provider's terms require                                                                                                                                                                                                                                                                  |
| `GEOCODE_PROVIDER`             | `nominatim` (default), `photon` or `mapbox`                                                                                         | Your choice; for production volume self-host Nominatim or Photon                                                                                                                                                                                                                                             |
| `GEOCODE_URL`                  | Provider endpoint (defaults to the public one of the chosen provider)                                                               | Your provider base URL                                                                                                                                                                                                                                                                                       |
| `GEOCODE_TOKEN`                | Access token (Mapbox only)                                                                                                          | Mapbox console → Create access token (geocoding scope)                                                                                                                                                                                                                                                       |
| `GEOCODE_CONTACT`              | Identifies your deployment to the provider (the [OSM policy](https://operations.osmfoundation.org/policies/nominatim/) asks for it) | An e-mail or URL someone can reach you at                                                                                                                                                                                                                                                                    |
| `SMTP_HOST` / `SMTP_PORT`      | Password-reset mail (587 with STARTTLS, 465 implicit TLS)                                                                           | Transactional e-mail provider (Port25, SES, Brevo, Mailgun…) or your own server; the port they document                                                                                                                                                                                                      |
| `SMTP_USER` / `SMTP_PASS`      | SMTP credentials                                                                                                                    | The provider's SMTP credentials (store as secrets)                                                                                                                                                                                                                                                           |
| `SMTP_FROM`                    | Envelope/From address, e.g. `Rodek <no-reply@yourdomain.com>`                                                                       | A sender your provider verified for your domain                                                                                                                                                                                                                                                              |
| `PAYMENT_PROVIDER`             | `mercadopago` or `stripe` (absent = payments off)                                                                                   | Your provider of choice                                                                                                                                                                                                                                                                                      |
| `DELIVERY_FEE_CENTS`           | Fee charged per delivery, in cents (e.g. `900` = R$ 9,00). 0 disables charging                                                      | Your pricing                                                                                                                                                                                                                                                                                                 |
| `CURRENCY`                     | ISO code of the fee (default `BRL`)                                                                                                 | Your market                                                                                                                                                                                                                                                                                                  |
| `SUBSCRIPTION_PRICE_CENTS`     | Monthly plan offered in the account menu. 0 disables it                                                                             | Your pricing                                                                                                                                                                                                                                                                                                 |
| `MERCADOPAGO_ACCESS_TOKEN`     | Mercado Pago API token (secret)                                                                                                     | [developers.mercadopago.com](https://www.mercadopago.com.br/developers/panel/app) → Your integrations → your app → Credentials → production access token                                                                                                                                                     |
| `MERCADOPAGO_WEBHOOK_SECRET`   | Secret to verify the `x-signature` of Mercado Pago webhooks (secret)                                                                | Same panel → Webhooks → Configure notifications → secret signature; point the payment/subscription events at `https://<your-app>/api/webhooks/mercadopago`                                                                                                                                                   |
| `MERCADOPAGO_API_URL`          | Advanced: alternative API base (default `https://api.mercadopago.com`)                                                              | Leave unset unless self-proxying                                                                                                                                                                                                                                                                             |
| `STRIPE_SECRET_KEY`            | Stripe API key (secret)                                                                                                             | [dashboard.stripe.com](https://dashboard.stripe.com/apikeys) → Secret key                                                                                                                                                                                                                                    |
| `STRIPE_WEBHOOK_SECRET`        | Secret of the webhook endpoint (secret)                                                                                             | Stripe dashboard → Developers → Webhooks → add endpoint `https://<your-app>/api/webhooks/stripe` → signing secret                                                                                                                                                                                            |
| `STRIPE_SUBSCRIPTION_PRICE_ID` | Recurring price for the subscription mode (`price_…`)                                                                               | Stripe dashboard → Product catalog → create a recurring monthly price → copy its id. Only needed when `SUBSCRIPTION_PRICE_CENTS` > 0 and `PAYMENT_PROVIDER=stripe`                                                                                                                                           |
| `STRIPE_API_URL`               | Advanced: alternative API base (default `https://api.stripe.com`)                                                                   | Leave unset unless self-proxying                                                                                                                                                                                                                                                                             |

Pix and installments depend on your provider account: Mercado Pago offers Pix natively and Checkout Pro offers the installments up to 12x; Stripe offers Pix to businesses with Brazilian accounts and lets the customer pick installments when the account supports them (`payment_method_options[card][installments][enabled]` is set by Rodek).

<a id="deploying"></a>

## Deploying

```sh
# 1. create the D1 database and paste the returned database_id into wrangler.toml
npx wrangler d1 create ronda-db

# 2. apply the schema to it
npx wrangler d1 migrations apply ronda-db --remote

# 3. set APP_URL (and any other non-secret vars) in the [vars] section of wrangler.toml

# 4. secrets (repeat wrangler secret put for each one you use)
npx wrangler secret put SMTP_HOST
npx wrangler secret put SMTP_PORT
npx wrangler secret put SMTP_USER
npx wrangler secret put SMTP_PASS
npx wrangler secret put SMTP_FROM
npx wrangler secret put MERCADOPAGO_ACCESS_TOKEN
npx wrangler secret put MERCADOPAGO_WEBHOOK_SECRET
npx wrangler secret put STRIPE_SECRET_KEY
npx wrangler secret put STRIPE_WEBHOOK_SECRET

# 5. publish
npx wrangler deploy
```

After the first deploy, register the provider webhooks (URLs in the table above) — the providers then keep the board, the receipts and the subscription state up to date.

## Layout

| Folder          | Contents                                                              |
| --------------- | --------------------------------------------------------------------- |
| `src/`          | Worker: routes, services, domain rules, Durable Object, retention job |
| `public/`       | Board, courier web app, landing page                                  |
| `apps/courier/` | Flutter courier app                                                   |
| `migrations/`   | D1 schema                                                             |
| `test/`, `e2e/` | Vitest and Playwright                                                 |

## FAQ

**Why not OpenStreetMap tiles by default?** The [tile usage policy](https://operations.osmfoundation.org/policies/tiles/) asks production traffic to self-host or use a provider that allows it. `MAP_TILE_URL` points the board at yours; without it the board draws its own city, which is how the local demo and the tests run offline.

**Does the courier app track all day?** No. Only between pickup and delivery, with sharing on.

**Port 8861 is busy.** Run `npx wrangler dev --local --port <other>`.

## Roadmap

- [x] Dispatch board, history, team and receipts
- [x] Courier app (Flutter and browser) with offline queue
- [x] EN, PT-BR, ES
- [x] Real tile source and address search
- [x] Delivery fees and subscription (Mercado Pago or Stripe)
- [ ] Store management and more than one dispatcher
- [ ] iOS build and battery measurement

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · [CHANGELOG.md](CHANGELOG.md)

MIT. The Geologica and Golos Text fonts are under the SIL Open Font License; the icons come from the lucide-static package (ISC); MapLibre GL JS is BSD-3-Clause.

<div align="center">

[Edson Cantuaria](https://edsondev.com.br) · [↑](#readme-top)

</div>
