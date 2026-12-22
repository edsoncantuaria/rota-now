import { Hono } from 'hono';
import { isDemo } from '../demo';
import type { AppBindings, Env } from '../env';
import { paymentSettings } from '../payments/service';

export const DEFAULT_MAP_STYLE = 'https://tiles.openfreemap.org/styles/positron';
export const DEFAULT_MAP_STYLE_DARK = 'https://tiles.openfreemap.org/styles/dark';

/** Public, secret-free settings the web app reads at start-up. */
export function publicConfig(env: Env) {
  const payments = paymentSettings(env);
  return {
    demo: isDemo(env),
    mapStyleUrl: env.MAP_STYLE_URL || DEFAULT_MAP_STYLE,
    mapStyleDarkUrl: env.MAP_STYLE_URL_DARK || env.MAP_STYLE_URL || DEFAULT_MAP_STYLE_DARK,
    courierAppUrl: env.COURIER_APP_URL || null,
    subscription:
      payments && payments.subscriptionCents > 0
        ? { priceCents: payments.subscriptionCents, currency: payments.currency }
        : null,
  };
}

export const configRoutes = new Hono<AppBindings>();

configRoutes.get('/', (c) =>
  c.json(publicConfig(c.env), 200, { 'cache-control': 'public, max-age=300' }),
);
