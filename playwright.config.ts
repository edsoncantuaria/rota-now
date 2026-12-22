import { defineConfig, devices } from '@playwright/test';

/** Web project port. The tiles project runs its own Worker below. */
export const PORT = 8862;
const TILES_PORT = 8863;
/** Local doubles (tests only): SMTP reset mail, geocoding, map tiles, Mercado Pago API. */
export const SMTP_PORT = 18893;
export const GEOCODE_PORT = 18894;
export const TILE_PORT = 18895;
export const MP_PORT = 18896;

const prepare = (persist: string) =>
  `node scripts/vendor.mjs && rm -rf ${persist} && npx wrangler d1 migrations apply rotanow-db --local --persist-to ${persist} && ROTANOW_PERSIST_TO="$PWD/${persist}/v3" tsx scripts/seed-demo.ts`;

const worker = (port: number, persist: string, extra: Record<string, string>) => {
  const vars = [
    `SMTP_HOST:127.0.0.1`,
    `SMTP_PORT:${SMTP_PORT}`,
    `SMTP_USER:e2e`,
    `SMTP_PASS:e2e-pass`,
    `SMTP_FROM:no-reply@rodek.test`,
    `APP_URL:http://127.0.0.1:${port}`,
    `AUTH_LIMITS_MAX:500`,
    `GEOCODE_PROVIDER:nominatim`,
    `GEOCODE_URL:http://127.0.0.1:${GEOCODE_PORT}`,
    `GEOCODE_CONTACT:e2e@rodek.test`,
    `PAYMENT_PROVIDER:mercadopago`,
    `DELIVERY_FEE_CENTS:900`,
    `SUBSCRIPTION_PRICE_CENTS:4990`,
    `MERCADOPAGO_ACCESS_TOKEN:APP_USR-e2e-token`,
    `MERCADOPAGO_API_URL:http://127.0.0.1:${MP_PORT}`,
    `MERCADOPAGO_WEBHOOK_SECRET:e2e-mp-secret`,
    ...Object.entries(extra).map(([k, v]) => `${k}:${v}`),
  ];
  return `${prepare(persist)} && npx wrangler dev --local --port ${port} --persist-to ${persist} ${vars
    .map((v) => `--var "${v}"`)
    .join(' ')}`;
};

export default defineConfig({
  testDir: 'e2e',
  globalSetup: 'e2e/global-setup.ts',
  globalTeardown: 'e2e/global-teardown.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  reporter: [['list']],
  projects: [
    {
      name: 'web',
      testIgnore: /tiles\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        baseURL: `http://127.0.0.1:${PORT}`,
        locale: 'pt-BR',
      },
    },
    {
      name: 'tiles',
      testMatch: /tiles\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        baseURL: `http://127.0.0.1:${TILES_PORT}`,
        locale: 'pt-BR',
      },
    },
  ],
  webServer: [
    {
      command: worker(PORT, '.wrangler/e2e', {}),
      url: `http://127.0.0.1:${PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command: worker(TILES_PORT, '.wrangler/e2e-tiles', {
        MAP_TILE_URL: `http://127.0.0.1:${TILE_PORT}/{z}/{x}/{y}.png`,
        MAP_TILE_ATTRIBUTION: '© OpenStreetMap contributors',
      }),
      url: `http://127.0.0.1:${TILES_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
