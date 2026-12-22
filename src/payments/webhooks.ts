/* Payment webhooks: signature verification in constant time, provider resource fetch,
 * and settlement into order/subscription state. */

import { and, eq } from 'drizzle-orm';
import { hmacSha256Hex, timingSafeEqual } from '../lib/crypto';
import { isRecentTs, mercadoPagoManifest, parseSignedHeader, signedValue } from '../lib/signature';
import type { AppDb } from '../db/client';
import { payments } from '../db/schema';
import type { Env } from '../env';
import type { PaymentRow } from './dto';
import * as mp from './mercadopago';
import * as stripe from './stripe';
import { settlePayment, type Outcome, type OutcomeStatus, type Provider } from './service';

async function rowByReference(db: AppDb, reference: string): Promise<PaymentRow | undefined> {
  if (!reference) return undefined;
  return db.select().from(payments).where(eq(payments.id, reference)).get();
}

async function rowByProviderRef(
  db: AppDb,
  provider: Provider,
  ref: string,
): Promise<PaymentRow | undefined> {
  if (!ref) return undefined;
  return db
    .select()
    .from(payments)
    .where(and(eq(payments.provider, provider), eq(payments.providerRef, ref)))
    .get();
}

const MP_STATUS: Record<string, OutcomeStatus> = {
  approved: 'approved',
  authorized: 'approved',
  in_process: 'pending',
  pending: 'pending',
  rejected: 'rejected',
  cancelled: 'canceled',
  canceled: 'canceled',
  refunded: 'refunded',
  charged_back: 'refunded',
};

const MP_SUBSCRIPTION: Record<string, OutcomeStatus> = {
  authorized: 'approved',
  pending: 'pending',
  paused: 'pending',
  cancelled: 'canceled',
};

/** Verifies the x-signature header against every data.id candidate the notification may use. */
async function verifyMercadoPago(
  env: Env,
  headers: { signature: string | undefined; requestId: string | undefined },
  candidates: string[],
): Promise<boolean> {
  const secret = env.MERCADOPAGO_WEBHOOK_SECRET;
  if (!secret || !headers.signature) return false;
  const pairs = parseSignedHeader(headers.signature);
  const ts = signedValue(pairs, 'ts');
  const v1 = signedValue(pairs, 'v1');
  if (!ts || !v1) return false;
  for (const dataId of candidates) {
    const manifest = mercadoPagoManifest(dataId, headers.requestId ?? null, ts);
    if (timingSafeEqual(await hmacSha256Hex(secret, manifest), v1)) return true;
  }
  return false;
}

const pick = (...values: unknown[]): string =>
  values.map((v) => (v === undefined || v === null ? '' : String(v))).find((v) => v !== '') ?? '';

export type WebhookStatus = 200 | 401 | 500;

/** Mercado Pago webhook: signature first, then the provider resource, then our state. */
export async function handleMercadoPagoWebhook(
  db: AppDb,
  env: Env,
  input: {
    signature: string | undefined;
    requestId: string | undefined;
    query: URLSearchParams;
    body: unknown;
  },
  now: number,
): Promise<WebhookStatus> {
  const config = mp.mercadoPagoConfig(env);
  const body = (input.body ?? {}) as { data?: { id?: unknown }; type?: string; topic?: string };
  const query = input.query;
  const dataId = pick(query.get('data.id'), query.get('data_id'), query.get('id'), body.data?.id);
  if (!(await verifyMercadoPago(env, input, [dataId]))) return 401;
  if (!config) return 500;
  const kind = pick(query.get('type'), query.get('topic'), body.type, body.topic);
  if (kind === 'subscription_preapproval') {
    const id = pick(query.get('id'), body.data?.id);
    const sub = await mp.getPreapproval(config, id);
    const row = await rowByProviderRef(db, 'mercadopago', sub.id);
    if (row)
      await settlePayment(db, env, row, { status: MP_SUBSCRIPTION[sub.status] ?? 'pending' }, now);
    return 200;
  }
  const payment = await mp.getPayment(config, pick(query.get('id'), body.data?.id));
  const row = await rowByReference(db, payment.externalReference);
  if (row)
    await settlePayment(
      db,
      env,
      row,
      {
        status: MP_STATUS[payment.status] ?? 'pending',
        method: payment.method,
        installments: payment.installments,
        providerPaymentId: payment.id,
      },
      now,
    );
  return 200;
}

const STRIPE_TOLERANCE_MS = 5 * 60_000;

/** Verifies the Stripe-Signature header over the raw body (v1 entries, within tolerance). */
export async function verifyStripe(
  secret: string,
  header: string | undefined,
  rawBody: string,
  now: number,
): Promise<boolean> {
  if (!secret || !header) return false;
  const pairs = parseSignedHeader(header);
  const t = signedValue(pairs, 't');
  if (!t || !isRecentTs(t, now, STRIPE_TOLERANCE_MS)) return false;
  const expected = await hmacSha256Hex(secret, `${t}.${rawBody}`);
  for (const pair of pairs)
    if (pair.key === 'v1' && timingSafeEqual(expected, pair.value)) return true;
  return false;
}

interface StripeEvent {
  type?: string;
  data?: { object?: Record<string, unknown> };
}

const sessionOf = (event: StripeEvent) => {
  const object = event.data?.object ?? {};
  const objectMeta = (object.metadata ?? {}) as Record<string, string>;
  return {
    object,
    mode: String(object.mode ?? 'payment'),
    paymentStatus: String(object.payment_status ?? 'unpaid'),
    method:
      (Array.isArray(object.payment_method_types) && object.payment_method_types[0]) === 'pix'
        ? ('pix' as const)
        : ('card' as const),
    reference: String(object.client_reference_id ?? objectMeta.reference ?? ''),
    subscription: String(object.subscription ?? ''),
    amountCents: Number(object.amount_total ?? 0),
  };
};

/** Stripe webhook: signature over the raw body, then the event, then our state. */
export async function handleStripeWebhook(
  db: AppDb,
  env: Env,
  input: { signature: string | undefined; rawBody: string; body: unknown },
  now: number,
): Promise<WebhookStatus> {
  const secret = env.STRIPE_WEBHOOK_SECRET;
  const config = stripe.stripeConfig(env);
  if (!secret || !config) return 500;
  if (!(await verifyStripe(secret, input.signature, input.rawBody, now))) return 401;
  const event = (input.body ?? {}) as StripeEvent;
  const type = event.type ?? '';
  const session = sessionOf(event);
  if (type.startsWith('customer.subscription.')) {
    const row = await rowByProviderRef(db, 'stripe', String(session.object.id ?? ''));
    if (row) {
      const status = String(session.object.status ?? 'active');
      await settlePayment(
        db,
        env,
        row,
        {
          status: status === 'active' ? 'approved' : status === 'past_due' ? 'pending' : 'canceled',
        },
        now,
      );
    }
    return 200;
  }
  const row = await rowByReference(db, session.reference);
  if (!row) return 200;
  const outcome: Outcome = {
    status: type === 'checkout.session.async_payment_failed' ? 'rejected' : 'pending',
    method: session.method,
    providerPaymentId: session.object.id ? String(session.object.id) : undefined,
  };
  if (type === 'checkout.session.completed' || type === 'checkout.session.async_payment_succeeded')
    outcome.status = session.paymentStatus === 'paid' ? 'approved' : 'pending';
  else if (type === 'checkout.session.expired') outcome.status = 'canceled';
  else if (type === 'charge.refunded') outcome.status = 'refunded';
  else if (type !== 'checkout.session.async_payment_failed') return 200;
  if (row.kind === 'subscription' && type === 'checkout.session.completed') {
    const updated = await db
      .update(payments)
      .set({ providerRef: session.subscription || row.providerRef, updatedAt: now })
      .where(eq(payments.id, row.id))
      .returning()
      .get();
    if (updated) await settlePayment(db, env, updated, outcome, now);
    return 200;
  }
  await settlePayment(db, env, row, outcome, now);
  return 200;
}
