/* Provider webhooks: signature-verified, then the provider resource, then our state.
 * Unsigned or tampered calls are rejected before any resource is fetched. */

import { Hono } from 'hono';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { handleMercadoPagoWebhook, handleStripeWebhook } from '../payments/webhooks';
import { readJson } from './http';

export const webhookRoutes = new Hono<AppBindings>();

webhookRoutes.post('/mercadopago', async (c) => {
  const body = await readJson(c);
  const status = await handleMercadoPagoWebhook(
    getDb(c.env.DB),
    c.env,
    {
      signature: c.req.header('x-signature'),
      requestId: c.req.header('x-request-id'),
      query: new URL(c.req.url).searchParams,
      body,
    },
    Date.now(),
  );
  return c.body(null, status);
});

webhookRoutes.post('/stripe', async (c) => {
  const rawBody = await c.req.text();
  const status = await handleStripeWebhook(
    getDb(c.env.DB),
    c.env,
    { signature: c.req.header('stripe-signature'), rawBody, body: readJsonSync(rawBody) },
    Date.now(),
  );
  return c.body(null, status);
});

/** The Stripe signature covers the raw bytes, so the body is parsed after verification. */
function readJsonSync(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}
