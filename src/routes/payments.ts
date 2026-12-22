/* Dispatcher payment routes: charge the delivery fee (Pix or card, partial allowed) and the
 * monthly subscription. All of them answer 503 when no provider is configured. */

import { Hono } from 'hono';
import { paymentInput } from '../domain/validation';
import { getDb } from '../db/client';
import type { AppBindings, Env } from '../env';
import { allow } from '../lib/rate-limit';
import { HOUR, MINUTE } from '../lib/time';
import {
  approvedCents,
  chargeDelivery,
  paymentSettings,
  startSubscription,
  subscriptionOf,
  toPaymentDto,
  paymentEventsOf,
} from '../payments/service';
import { findOrder } from '../services/orders';
import { readBody } from './http';

export const paymentRoutes = new Hono<AppBindings>();

const PAY_LIMIT = { max: 20, windowMs: HOUR };
const SUB_LIMIT = { max: 5, windowMs: 15 * MINUTE };

/** What the board needs to show the charge UI; also the receipt's money facts. */
export function paymentSummary(env: Env) {
  const settings = paymentSettings(env);
  if (!settings)
    return { enabled: false, feeCents: 0, currency: 'BRL', subscriptionEnabled: false };
  return {
    enabled: settings.feeCents > 0,
    feeCents: settings.feeCents,
    currency: settings.currency,
    subscriptionEnabled: settings.subscriptionCents > 0,
  };
}

paymentRoutes.get('/orders/:id', async (c) => {
  const { businessId } = c.get('user');
  const order = await findOrder(getDb(c.env.DB), businessId, c.req.param('id'));
  if (!order) return c.json({ error: 'not_found' }, 404);
  const rows = await paymentEventsOf(getDb(c.env.DB), order.id);
  return c.json({
    feeCents: paymentSettings(c.env)?.feeCents ?? 0,
    paidCents: await approvedCents(getDb(c.env.DB), order.id),
    payments: rows.map(toPaymentDto),
  });
});

paymentRoutes.post('/orders/:id', async (c) => {
  const { businessId, email } = c.get('user');
  const body = await readBody(c, paymentInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env.DB);
  if (!(await allow(db, { key: `pay:${businessId}`, ...PAY_LIMIT }, Date.now())))
    return c.json({ error: 'too_many_attempts' }, 429);
  const order = await findOrder(db, businessId, c.req.param('id'));
  if (!order) return c.json({ error: 'not_found' }, 404);
  if (order.status === 'canceled') return c.json({ error: 'invalid_state' }, 409);
  const result = await chargeDelivery(
    db,
    c.env,
    businessId,
    { id: order.id, customer: order.customer, number: order.number, payerEmail: email },
    body.data,
    Date.now(),
  );
  if (result.ok) return c.json({ ok: true, payment: toPaymentDto(result.payment) }, 201);
  const status =
    result.error === 'payments_disabled' ? 503 : result.error === 'provider_failed' ? 502 : 400;
  return c.json({ error: result.error }, status);
});

paymentRoutes.get('/subscription', async (c) => {
  const { businessId } = c.get('user');
  const settings = paymentSettings(c.env);
  if (!settings) return c.json({ error: 'payments_disabled' }, 503);
  return c.json({
    ...paymentSummary(c.env),
    subscriptionPriceCents: settings.subscriptionCents,
    ...(await subscriptionOf(getDb(c.env.DB), businessId)),
  });
});

paymentRoutes.post('/subscription', async (c) => {
  const { businessId, email } = c.get('user');
  const db = getDb(c.env.DB);
  if (!(await allow(db, { key: `sub:${businessId}`, ...SUB_LIMIT }, Date.now())))
    return c.json({ error: 'too_many_attempts' }, 429);
  const result = await startSubscription(db, c.env, businessId, email, Date.now());
  if (!result.ok)
    return c.json({ error: result.error }, result.error === 'not_configured' ? 503 : 502);
  return c.json({ ok: true, url: result.url, paymentId: result.paymentId }, 201);
});
