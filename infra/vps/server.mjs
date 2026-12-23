// Serves the built Worker and web app on Node through Miniflare (workerd), without Cloudflare.
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Miniflare } from 'miniflare';

const root = resolve(process.env.ROTANOW_ROOT ?? '/app');
const dataDir = resolve(process.env.DATA_DIR ?? '/data');
const port = Number(process.env.PORT ?? 3000);

/** Forwarded to the Worker only when set. Test-only switches are deliberately absent. */
const OPTIONAL = [
  'COURIER_APP_URL',
  'PRINTER_ALLOW_PRIVATE',
  'AUTH_LIMITS_MAX',
  'POSITION_RETENTION_DAYS',
  'COURIER_STOPPED_MINUTES',
  'MAP_TILE_URL',
  'MAP_TILE_ATTRIBUTION',
  'MAP_STYLE_URL',
  'MAP_STYLE_URL_DARK',
  'MAP_ORIGIN_LAT',
  'MAP_ORIGIN_LNG',
  'GEOCODE_PROVIDER',
  'GEOCODE_URL',
  'GEOCODE_TOKEN',
  'GEOCODE_CONTACT',
  'GEOCODE_FALLBACK_URL',
  'GOOGLE_MAPS_API_KEY',
  'GOOGLE_GEOCODE_URL',
  'ARCGIS_URL',
  'ARCGIS_API_KEY',
  'VIACEP_URL',
  'OSRM_BASE_URL',
  'VROOM_BASE_URL',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_FROM',
  'PAYMENT_PROVIDER',
  'DELIVERY_FEE_CENTS',
  'SUBSCRIPTION_PRICE_CENTS',
  'CURRENCY',
  'MERCADOPAGO_ACCESS_TOKEN',
  'MERCADOPAGO_API_URL',
  'MERCADOPAGO_WEBHOOK_SECRET',
  'STRIPE_SECRET_KEY',
  'STRIPE_API_URL',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_SUBSCRIPTION_PRICE_ID',
  'GRAPHHOPPER_URL',
  'GRAPHHOPPER_PROFILE',
  'GRAPHHOPPER_API_KEY',
  'VALHALLA_BASE_URL',
  'FOGO_CRUZADO_EMAIL',
  'FOGO_CRUZADO_PASSWORD',
  'FOGOCRUZADO_BASE_URL',
  'FOGOCRUZADO_STATE',
  'FOGOCRUZADO_STATES',
  'RISK_FETCH_TIMEOUT_MS',
  'OPENROUTER_API_KEY',
  'OPENROUTER_BUZZ_MODEL',
  'OPENROUTER_DAILY_BUDGET_USD',
  'ISP_CSV_URL',
  'DATARIO_FAVELAS_URL',
  'RISK_SYNC',
  'RISK_BASELINE',
  'RISK_STRUCTURAL_FAVELA',
  'TRAFFIC_PROVIDER',
  'TRAFFIC_API_KEY',
];

if (!process.env.APP_URL) {
  console.error(
    'APP_URL is required (the public address, for example https://rotanow.example.com)',
  );
  process.exit(1);
}
const appUrl = new URL(process.env.APP_URL).origin;

const bindings = { APP_URL: appUrl };
for (const name of OPTIONAL) if (process.env[name]) bindings[name] = process.env[name];
// Demo data and the daily reset only on an explicit request: real accounts otherwise.
if (process.env.SEED_DEMO === '1') bindings.SEED_DEMO = '1';

const script = join(root, 'dist', 'index.js');
const sqlModules = readdirSync(join(root, 'dist'))
  .filter((file) => file.endsWith('.sql'))
  .map((file) => ({ type: 'Text', path: join(root, 'dist', file) }));

const mf = new Miniflare({
  host: process.env.HOST ?? '0.0.0.0',
  port,
  // The proxy in front terminates TLS: the Worker sees the public origin (secure cookies, origin check).
  upstream: appUrl,
  // No invented IP geolocation: without Cloudflare the request carries none.
  cf: {},
  modules: [{ type: 'ESModule', path: script }, ...sqlModules],
  modulesRoot: join(root, 'dist'),
  compatibilityDate: '2025-06-01',
  compatibilityFlags: ['nodejs_compat'],
  bindings,
  durableObjects: {
    LIVE: { className: 'LiveHub', useSQLite: true },
    DEMO_DB: { className: 'DemoDatabase', useSQLite: true },
  },
  durableObjectsPersist: join(dataDir, 'do'),
  // Mirrors [assets] of wrangler.toml.
  assets: {
    directory: join(root, 'web', 'dist'),
    binding: 'ASSETS',
    routerConfig: {
      has_user_worker: true,
      static_routing: {
        user_worker: [
          '/api/*',
          '/health',
          '/robots.txt',
          '/sitemap.xml',
          '/app',
          '/app/*',
          '/painel',
          '/painel.html',
          '/historico.html',
          '/equipe.html',
          '/entrar.html',
        ],
      },
    },
    assetConfig: { not_found_handling: 'single-page-application' },
  },
});

await mf.ready;
console.log(
  `rotanow listening on :${port} as ${appUrl}${bindings.SEED_DEMO ? ' (demo seed)' : ''}`,
);

/* Miniflare does not fire cron triggers: the two of wrangler.toml run from here. */
const RISK_CRON = '*/10 * * * *';
const DAILY_CRON = '17 6 * * *';

async function scheduled(cron) {
  try {
    const worker = await mf.getWorker();
    const { outcome } = await worker.scheduled({ cron });
    if (outcome !== 'ok') console.error(`scheduled ${cron}: ${outcome}`);
  } catch (error) {
    console.error(`scheduled ${cron} failed`, error);
  }
}

// The first risk load and source read happen now, not when the first person opens the map.
void scheduled(RISK_CRON);
const frequent = setInterval(() => void scheduled(RISK_CRON), 10 * 60_000);
let daily;
function scheduleDaily() {
  const next = new Date();
  next.setUTCHours(6, 17, 0, 0);
  if (next.getTime() <= Date.now()) next.setUTCDate(next.getUTCDate() + 1);
  daily = setTimeout(() => {
    void scheduled(DAILY_CRON);
    scheduleDaily();
  }, next.getTime() - Date.now());
}
scheduleDaily();

for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, async () => {
    clearInterval(frequent);
    clearTimeout(daily);
    await mf.dispose();
    process.exit(0);
  });
