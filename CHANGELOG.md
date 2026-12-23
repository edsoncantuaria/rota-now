# Changelog

## Screens without jargon, record validation — 2026-12-23

- The route comparison shows "Estimated traffic" with an info button; engine, traffic source and their limits moved there, in web and driver app.
- The audit record is masked and has a Validate button (`GET /api/risk/audit/{key}/verify`): valid or not, when, by whom and for which company.
- Police districts are named instead of their source code; a data source without access says so and explains it.
- Queue filters and landing links wrap instead of hiding sideways; unassigned loads have a package marker instead of "?"; the tracking link is offered through Copy and Open.
- Driver app: the planner is translated in Portuguese and Spanish, "hub" became pickup point, and the server address moved under Advanced on the pairing screen.

## Label printing: Zebra or A4 — 2026-12-23

- The print dialog starts with two choices, Zebra or A4 to cut out. A Zebra on USB is found by the browser (Chrome and Edge) and prints with one press; the system printer and a network printer (under Advanced, sent by the server with SSRF restrictions) remain.
- A4 sheets with cutting guides: 4 labels of 100×150 or 10 of 100×50 per page, a single one centred.
- Driver app: finds the printer on the Wi-Fi, prints a load's label and offers A4 through the system print dialog.
- The local print bridge script was removed.

## Courier app: clearer flows, voice chat and history

- Confirming a pickup more than 150 m from the store, or without a reliable position, asks first; the order timeline records it (`pickup_offsite`), also through the offline queue.
- Welcome screen with language choice on the first launch.
- Changing company goes offline on the one left and online on the one entered, without signing out; a failed "offline" is sent when the network returns.
- Street tiles come from OpenStreetMap, which needs no API key; the dark theme filters them.
- Voice messages between driver and central (up to 3 minutes), chat grouped by day and kept for 7 days (migration `0014_chat_audio_history`).
- History of pickups, deliveries and failures for the driver (app) and per driver for the central (web).
- Delivery proof in four steps.
- Redesigned screens with the main action within thumb reach, 48 dp targets and one animated truck as the loading indicator.
- A GPS fix no longer rebuilds the whole app.

## The whole state of Rio de Janeiro — 2026-12-23

- Maps (web and courier app) open on the whole state, with its outline; "Fit" narrows the board to the operation.
- ISP-RJ baseline for all 137 police districts and 92 municipalities (it covered 36 districts of the capital), each with its municipality; favela limits of the whole capital. Databases with the older cut reload it.
- Fixed statistics of districts that serve several municipalities: the quoted municipality list shifted their columns.
- Speed cameras of the whole state.
- The zone layer works on a state-wide view.
- The live area of Rio is the outline of the metro municipalities Fogo Cruzado reports on; routes elsewhere in the state say they have historical statistics only.
- Fogo Cruzado: times marked `Z` are read as Brasília time, and the client identifies itself.

## Honest route risk, live sources, cameras and mentions — 2026-12-23

- Every risk route states its coverage (`full`, `partial`, `none`) and the only title the safer option may carry. Outside the area with data it is never called safe; web and app show the alert, the heuristic notice, the state of the live sources and the last reading.
- Fogo Cruzado: several states (`FOGOCRUZADO_STATES`, default RJ, PE, BA, PA), Brasília time, session refresh, time limits on every source, HTTP 429 with `Retry-After`, and a warning when the page cap cuts the list.
- Without a cron, live sources are read on demand (at most every 15 minutes); demonstration events stay alive in the demo (migration `0013_risk_transparency`).
- Fixed speed cameras from OpenStreetMap (ODbL), downloaded beforehand by `scripts/risk/update-speed-cameras.ts`.
- "What people are saying about the area": recent web mentions through OpenRouter, only with a cited link, source and date and time; 30 minute cache and daily spending ceiling. It never changes a score or a route.

## Structured addresses, CEP first — 2026-12-23

- The address starts with the CEP: a ViaCEP lookup fills street, neighbourhood, city and state. A CEP that is not found leaves the fields open for typing.
- Number, complement, neighbourhood, city, state and reference are separate, editable fields, stored for orders, stores and planner stops (migration `0012_address_fields`).
- An address the map cannot find is not a dead end: the form asks to mark a nearby point. The courier app sheets still require that point.
- Suggestions and searches check the street, so a different street with the same house number is no longer accepted.
- The courier app shows number, complement and reference.
- CSV import reads CEP, number, complement, reference, city and state columns. A row with no coordinates whose address is not found is still reported as an error.

## Addresses with a house number — 2026-12-23

- An address with a house number always resolves to the best point available: the exact number when the map data has it, otherwise the street, with the typed number kept and the position marked as approximate. Suggestions and full searches retry with street and city before giving up.
- Address fields show what they are doing: suggestions while typing, a visible search button, searching and nothing-found states, and on failure the options to try again or pick on the map. Same behaviour in the courier app (`/api/courier/geocode?suggest=1`).

## Motion and icons — 2026-12-23

- Short entrances for panels, drawers, dialogs, lists, planner steps (in the direction of travel), toasts and route change states, with exits that never hold an action back. Everything is off under reduced motion.
- On the map, a driver marker is updated in place and the following camera moves at the marker's pace; in the app, the camera eases to a new route.
- One icon set and stroke weight on the web, no more text glyphs used as icons, and morphing state icons (menu, chevrons, password, theme, play, copy).

## Driver consent, driver focus and one path per action — 2026-12-22

- Changes to a route in execution are proposed to the driver, who accepts or declines (optional reason); without an answer in 10 minutes the route stays (migration `0010_route_proposals`; contract in `docs/app-contract.md`).
- Dispatch can show only one driver on the map and queue, independently of following; one bar states both and ends each.
- Duplicated actions removed: the second JSON export in the menu, the "Optimize routes" shortcut while the planner is open, the "Overview" button of the follow bar, reassigning from an alert while a proposal is pending; in the app, the second sharing control and company button on the account tab and the second step button in the load sheet.
- Panels that fail to load offer to try again; a press outside no longer discards a dialog with typed data.

## Operations: speed, follow and closing the delivery loop — 2026-12-22

- Dispatch shows speed and direction per vehicle, or says stopped, unknown or out of signal; a driver can be followed on the map (migration `0009_motion_operations`).
- One way at a time to give an address: typing, the map or the device location.
- Failed delivery with a structured reason from dispatch, rescheduling and a "Failed" queue filter.
- Performance report per driver (punctuality, utilization, distance) with CSV.
- Signed outbound webhooks with a delivery log, under Integrations.
- The demo drivers move along their deliveries (seed version 4).

## Driver credentials and floating route — 2026-12-22

- Company access only through a single-use activation code, bound to one phone; approval, suspension and revocation from the new Access panel, with a history per company (migration `0008_courier_credentials`).
- RotaNow Driver keeps several companies side by side, each with its own token, local data and queue.
- Floating route window over other apps, with a permanent notification when the permission is denied.
- GPS evidence sent with positions, check-ins and delivery confirmation.
- Fogo Cruzado secrets renamed to `FOGO_CRUZADO_EMAIL` and `FOGO_CRUZADO_PASSWORD`.

## Fixes from hands-on QA — 2026-12-22

- Route planner as a three-step wizard (start, stops, route) with one address field per point, type-ahead, map clicks turned into addresses and safe × fastest compared on the last step.
- New accounts start without any place; demo places renamed and the deployed demo re-seeds on its next request (seed version 2).
- House numbers: structured search with fallbacks, the typed number kept and the point marked as approximate when only the street is found.
- GPS anti-fraud (simulated location, IP mismatch, impossible speed), one alert per episode, badges on the board and blocked delivery for simulated locations (migration `0007_gps_antifraud`); contract in `docs/app-contract.md`.
- Fleet types truck, van, car and motorcycle; "My location" and driver markers with vehicle and last update.
- CSV import with headers in English, Portuguese or Spanish, comma, semicolon or tab, decimal commas and both date formats.
- Phone mask, toasts below the navigation with a dismiss button, main navigation with active state, logo to the board when signed in, new display font.

## Public demo on a SQLite Durable Object — 2026-12-22

- `DemoDatabase` Durable Object with a D1-compatible adapter (`prepare`, `bind`, `all`, `first`, `run`, `raw`, `batch` with `transactionSync`, `exec`), applying `migrations/*.sql` once each on first use.
- `wrangler.demo.toml` for `rotanow.edsondev.com.br`: no D1 binding, no cron trigger, `SEED_DEMO=1`, mobile app download URL.
- Automatic demo seed with `demo_state` concurrency control, plus lazy reset on the first request of a new day (America/Sao_Paulo) without re-running migrations; the bundled risk zones and demo events are part of the seed.
- Demo sign-in button on the login page (EN, PT-BR, ES) backed by `POST /api/auth/demo`; mail, charges and demo account password/email changes stay blocked.
- READMEs with the live demo and Android APK links at the top, current Zebra label logo and RotaNow Driver screenshots.

## Company logo on shipping labels — 2026-12-22

- Logo and name of the company on both Zebra label sizes, converted in the browser to a 1-bit `^GFA` graphic (migration `0006_company_logo`).
- Label window: upload, replace, remove and include toggle, with the same dots in preview, print and ZPL.
- `GET`, `PUT` and `DELETE /api/settings/label-branding`, with strict validation of the graphic.

## RotaNow Driver: detours, safe route and label scan — 2026-12-22

- One floating button reports a detour in two taps, with the current GPS position, through the offline queue.
- Safe and fastest route on the map with risk areas; the last result stays available offline, stamped with its time.
- Shipping label scan at pickup and delivery, checked offline.
- Signature pad: the hint disappears with the first stroke and signing no longer scrolls the screen.
- Route map keeps the path clear of the bottom sheet; truck and navigation icons on the pickup and delivery actions.

## Risk routes, flexible places and labels — 2026-12-22

- Risk engine with public data from ISP-RJ and Data.Rio, manual zones, live events and driver detours; safe and fastest route through GraphHopper, Valhalla or OSRM alternatives, with an immutable audit record (migration `0005_risk`).
- Web: risk layer, route comparison, zone drawing, detour alerts, saved places and one-off pickup addresses, three-step setup checklist.
- Public tracking shows an estimated window and hides the courier until the drop-off leg starts.
- Zebra ZPL II labels in two sizes, batch printing and a local print bridge.
- Optional PostGIS schema and GraphHopper configuration in `infra/risk-postgis/`.

## RotaNow web — 2026-12-22

- New web front end in `web/` (React, TypeScript, Vite, Tailwind, MapLibre GL JS): landing page, sign-in, Command Center, Route Planner and public tracking, in EN, PT-BR and ES, light and dark.
- Backend additions: `GET /api/config`, `GET /api/track/{token}/route`, delivery code and pickup on the tracking snapshot (migration `0004_recipient_code`).
- Removed the previous static front end, including the browser version of the courier app; the Flutter app replaces it. Old addresses redirect.

## Renovação visual — 2026-12-21

- Identidade nova "quadro de rotas do turno": papel frio `#EDF1F4`, faixa tinta `#17242E`, azul-rota `#1D6FB8` só em ação, rota e foco; fontes Geologica e Golos Text embutidas; raio máximo 6px, sem sombra decorativa.
- Ícones do pacote lucide-static (gerados por `scripts/icons.mjs`), logo PackageCheck; fim dos ícones e do logo desenhados à mão, da placa de sinalização e do mapa noturno.
- Landing nova com o painel real como protagonista em largura total e prova interativa do código de 4 dígitos.
- Painel em três zonas: fila colapsável com estado persistido, mapa claro com atribuição, detalhe sob demanda. Abas da fila sem contador, salvo o de atrasados.
- Corrigido: foco do controle de replay e aba de atrasados usavam uma variável CSS inexistente; cancelar um pedido já parcialmente pago passa a mostrar o valor pago; tema do Flutter com diálogo próprio.
- Teste de jornada novo (`e2e/journey.spec.ts`): foto do entregador, atribuição, coleta, cobrança parcial, cancelamento preservando o pago, CSV e novo login.
- Capturas, GIF, og e READMEs regenerados.

## Diferenciação visual — 2026-12-13

- Mapa noturno de asfalto (quarteirões escuros, rio água-mapa, canteiros), landing em campo asfalto com placas de sinalização de filete interno, vermelhão `#D2380F` na rota e na ação, fonte Overpass.
- Capturas regeneradas e `projeto.json` criado.

## Unreleased

- Rebrand: Ronda is now Rodek (name, semantic trio and tokens). The D1 database
  keeps its internal name `ronda-db`; no data migration is needed.
- Professional UI pass: deep asphalt map field with light signage plates (no
  pastel field, no glass), 6-8px radii, quiet dense chrome, and every control
  drawn by the design system (checkbox/radio, search, number, scrollbars;
  no native dialogs, selects or tooltips).
- Courier photo: upload in the team screen and the invite form (JPG/PNG/WebP,
  validated by magic bytes, 512 KB cap, downscaled in the browser), shown in
  the team list, the order panel, assignment and history; couriers without a
  photo keep the initial plate. Stored in D1 (migration `0002_courier_photo`).

## 1.1.0 - 2026-12-11

Production readiness: real providers, real charges, real tiles, wider tests.

- **Payments**: charge the delivery fee (and an optional monthly subscription) through
  Mercado Pago or Stripe, chosen by `PAYMENT_PROVIDER`. Pix with a copy-and-paste code, card
  through the hosted checkout with up to 12 installments, and partial payments (part now, the
  rest later). Provider webhooks are verified in constant time (Mercado Pago `x-signature`
  manifest, Stripe raw-body signature) and settle real state: payment rows, the order timeline
  and the subscription. The receipt shows the fee and what was actually paid.
- **Map**: the board draws raster tiles from the source in `MAP_TILE_URL` (with attribution),
  falling back to the drawn city offline. Address search through a geocoding provider
  (`nominatim` by default, `photon` or `mapbox` by env, deployment identified by
  `GEOCODE_CONTACT`); the picked address becomes the order's destination.
- **E-mail**: password reset goes through SMTP directly from the Worker (`SMTP_*` env), replacing
  the external relay script. Without SMTP the failure is visible (503), never a fake "ok", and
  the reset token is never exposed in the response.
- **Tests**: 63 unit/integration tests and 38 end-to-end tests, covering sign-up, orders,
  assignment, the courier round (offline queue, lock on the third wrong code), payment,
  password recovery and the tiled map, at 390, 768, 1366 and 1440 px.
- **Config**: `wrangler.toml` no longer carries a placeholder `database_id` (the deploy step
  creates the D1 database and you paste the id); every provider credential is an environment
  variable; `.env.example` and `.dev.vars.example` hold only the names. The demo seed is an
  explicit optional command and no credentials live in the README.

## 1.0.0 - 2026-12-10

First version.

- Dispatch board with live map, queue, assignment, replay, history, team and receipts.
- Courier app in Flutter and in the browser: consent, offline position queue, delivery code.
- Accounts with password recovery, export and deletion; daily route retention.
- Interface in English, Brazilian Portuguese and Spanish.
