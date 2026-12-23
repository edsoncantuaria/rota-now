import { defineConfig, devices } from '@playwright/test';

export const PORT = 8862;
/** Local doubles (tests only): SMTP, geocoding, map style and tiles, Mercado Pago, street routing. */
export const SMTP_PORT = 18893;
export const GEOCODE_PORT = 18894;
export const TILE_PORT = 18895;
export const MP_PORT = 18896;
export const ADMIN_PORT = 18897;
export const OSRM_PORT = 18898;
export const FOGO_PORT = 18899;
export const OPENROUTER_PORT = 18892;
export const APK_URL = 'https://downloads.example.com/rotanow-courier.apk';

const persist = '.wrangler/e2e';
const vars = {
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT,
  SMTP_USER: 'e2e',
  SMTP_PASS: 'e2e-pass',
  SMTP_FROM: 'no-reply@rotanow.test',
  APP_URL: `http://127.0.0.1:${PORT}`,
  AUTH_LIMITS_MAX: 500,
  GEOCODE_PROVIDER: 'nominatim',
  GEOCODE_URL: `http://127.0.0.1:${GEOCODE_PORT}`,
  GEOCODE_CONTACT: 'e2e@rotanow.test',
  VIACEP_URL: `http://127.0.0.1:${GEOCODE_PORT}`,
  // Local run: ignore the network's own geolocation; specs send test headers instead.
  GEO_TEST_HEADERS: '1',
  // Label specs print to a fake printer on loopback.
  PRINTER_TEST_LOOPBACK: '1',
  OSRM_BASE_URL: `http://127.0.0.1:${OSRM_PORT}`,
  MAP_STYLE_URL: `http://127.0.0.1:${TILE_PORT}/style/light.json`,
  MAP_STYLE_URL_DARK: `http://127.0.0.1:${TILE_PORT}/style/dark.json`,
  COURIER_APP_URL: APK_URL,
  PAYMENT_PROVIDER: 'mercadopago',
  DELIVERY_FEE_CENTS: 900,
  SUBSCRIPTION_PRICE_CENTS: 4990,
  MERCADOPAGO_ACCESS_TOKEN: 'APP_USR-e2e-token',
  MERCADOPAGO_API_URL: `http://127.0.0.1:${MP_PORT}`,
  MERCADOPAGO_WEBHOOK_SECRET: 'e2e-mp-secret',
  // Doubles with made-up credentials: no live source or paid search is ever reached.
  FOGO_CRUZADO_EMAIL: 'e2e@rotanow.test',
  FOGO_CRUZADO_PASSWORD: 'e2e-pass',
  FOGOCRUZADO_BASE_URL: `http://127.0.0.1:${FOGO_PORT}`,
  OPENROUTER_API_KEY: 'e2e-not-a-key',
  OPENROUTER_BASE_URL: `http://127.0.0.1:${OPENROUTER_PORT}`,
};

const server = [
  'npm run build:web',
  `rm -rf ${persist}`,
  `npx wrangler d1 migrations apply rotanow-db --local --persist-to ${persist}`,
  `ROTANOW_PERSIST_TO="$PWD/${persist}/v3" npx tsx scripts/seed-demo.ts`,
  `npx wrangler dev --local --port ${PORT} --persist-to ${persist} ${Object.entries(vars)
    .map(([k, v]) => `--var "${k}:${v}"`)
    .join(' ')}`,
].join(' && ');

export default defineConfig({
  testDir: 'e2e',
  testMatch: /.*\.spec\.ts/,
  globalSetup: 'e2e/global-setup.ts',
  globalTeardown: 'e2e/global-teardown.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: 'en-US',
    actionTimeout: 20_000,
    navigationTimeout: 30_000,
  },
  webServer: {
    command: server,
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 240_000,
  },
});
