/* Payment orchestration: creates charges at the configured provider, keeps the payments rows,
 * and settles outcomes into real order/business state. */

import { and, eq, sql } from 'drizzle-orm';
import { newId } from '../lib/crypto';
import { DAY } from '../lib/time';
import type { AppDb } from '../db/client';
import { businesses, payments } from '../db/schema';
import { isDemo } from '../demo';
import type { Env } from '../env';
import { notify } from '../live/notify';
import { recordEvent } from '../services/orders';
import { toPaymentDto, type PaymentRow } from './dto';
import * as mp from './mercadopago';
import * as stripe from './stripe';

export type Provider = 'mercadopago' | 'stripe';

export interface PaymentSettings {
  provider: Provider;
  feeCents: number;
  currency: string;
  subscriptionCents: number;
  stripePriceId: string;
}

/** When payments are not configured this returns null and the routes answer 503. */
export function paymentSettings(env: Env): PaymentSettings | null {
  if (isDemo(env)) return null;
  const provider = env.PAYMENT_PROVIDER;
  if (provider !== 'mercadopago' && provider !== 'stripe') return null;
  if (provider === 'mercadopago' && !mp.mercadoPagoConfig(env)) return null;
  if (provider === 'stripe' && !stripe.stripeConfig(env)) return null;
  return {
    provider,
    feeCents: Math.max(0, Math.round(Number(env.DELIVERY_FEE_CENTS ?? 0))),
    currency: env.CURRENCY ?? 'BRL',
    subscriptionCents: Math.max(0, Math.round(Number(env.SUBSCRIPTION_PRICE_CENTS ?? 0))),
    stripePriceId: env.STRIPE_SUBSCRIPTION_PRICE_ID ?? '',
  };
}

export type { PaymentRow };
export { toPaymentDto };

/** Sum of the approved charges for an order — the part of the fee already paid. */
export async function approvedCents(db: AppDb, orderId: string): Promise<number> {
  const row = await db
    .select({ total: sql<number>`coalesce(sum(${payments.amountCents}), 0)` })
    .from(payments)
    .where(and(eq(payments.orderId, orderId), eq(payments.status, 'approved')))
    .get();
  return row?.total ?? 0;
}

export interface ChargeRequest {
  method: 'pix' | 'card';
  installments: number;
  amountCents?: number;
}

type ChargeResult =
  | { ok: true; payment: PaymentRow }
  | {
      ok: false;
      error: 'payments_disabled' | 'invalid_amount' | 'invalid_installments' | 'provider_failed';
    };

/** Creates one charge attempt for a delivery fee. Partial amounts leave the rest due. */
export async function chargeDelivery(
  db: AppDb,
  env: Env,
  businessId: string,
  order: { id: string; customer: string; number: number; payerEmail: string },
  input: ChargeRequest,
  now: number,
): Promise<ChargeResult> {
  const settings = paymentSettings(env);
  if (!settings || settings.feeCents <= 0) return { ok: false, error: 'payments_disabled' };
  const paid = await approvedCents(db, order.id);
  const remaining = settings.feeCents - paid;
  const amountCents = input.amountCents ?? remaining;
  if (remaining <= 0) return { ok: false, error: 'invalid_amount' };
  if (amountCents < 50 || amountCents > remaining) return { ok: false, error: 'invalid_amount' };
  if (input.method === 'pix' && input.installments !== 1)
    return { ok: false, error: 'invalid_installments' };
  if (input.installments < 1 || input.installments > 12)
    return { ok: false, error: 'invalid_installments' };

  const id = newId();
  const inserted: PaymentRow = {
    id,
    businessId,
    orderId: order.id,
    kind: 'delivery',
    provider: settings.provider,
    providerRef: '',
    status: 'pending',
    method: input.method,
    installments: input.installments,
    amountCents,
    currency: settings.currency,
    checkoutUrl: null,
    pixCode: null,
    providerPaymentId: null,
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(payments).values(inserted);
  try {
    const charge =
      settings.provider === 'mercadopago'
        ? await mpCharge(env, inserted, order)
        : await stCharge(env, inserted, order);
    await db
      .update(payments)
      .set({
        providerRef: charge.ref,
        checkoutUrl: charge.url,
        pixCode: charge.pix,
        updatedAt: now,
      })
      .where(eq(payments.id, id));
  } catch {
    return { ok: false, error: 'provider_failed' };
  }
  const row = await db.select().from(payments).where(eq(payments.id, id)).get();
  return row ? { ok: true, payment: row } : { ok: false, error: 'provider_failed' };
}

async function mpCharge(
  env: Env,
  row: PaymentRow,
  order: { customer: string; number: number; payerEmail: string },
): Promise<{ ref: string; url: string | null; pix: string | null }> {
  const config = mp.mercadoPagoConfig(env)!;
  const title = `Entrega do pedido ${order.number} — ${order.customer}`;
  const backUrl = `${env.APP_URL}/historico.html`;
  if (row.method === 'pix') {
    const charge = await mp.createPixCharge(config, {
      amountCents: row.amountCents,
      description: title,
      externalReference: row.id,
      payerEmail: order.payerEmail,
    });
    return { ref: charge.id, url: null, pix: charge.pixCode || null };
  }
  const charge = await mp.createCardPreference(config, {
    amountCents: row.amountCents,
    title,
    externalReference: row.id,
    backUrl,
    currency: row.currency,
  });
  return { ref: charge.id, url: charge.url, pix: null };
}

async function stCharge(
  env: Env,
  row: PaymentRow,
  order: { customer: string; number: number },
): Promise<{ ref: string; url: string | null; pix: string | null }> {
  const config = stripe.stripeConfig(env)!;
  const charge = await stripe.createSession(config, {
    amountCents: row.amountCents,
    currency: row.currency,
    title: `Entrega do pedido ${order.number} — ${order.customer}`,
    reference: row.id,
    successUrl: `${env.APP_URL}/app?panel=history&paid=${row.id}`,
    cancelUrl: `${env.APP_URL}/app`,
    method: row.method as 'pix' | 'card',
  });
  return { ref: charge.id, url: charge.url, pix: null };
}

export type OutcomeStatus = 'approved' | 'rejected' | 'canceled' | 'refunded' | 'pending';

export interface Outcome {
  status: OutcomeStatus;
  method?: 'pix' | 'card' | 'unknown';
  installments?: number;
  providerPaymentId?: string;
}

/** Moves a payments row forward and updates the order/business it belongs to. */
export async function settlePayment(
  db: AppDb,
  env: Env,
  row: PaymentRow,
  outcome: Outcome,
  now: number,
): Promise<void> {
  const method = outcome.method ?? (row.method as Outcome['method']);
  await db
    .update(payments)
    .set({
      status: outcome.status,
      method,
      installments: outcome.installments ?? row.installments,
      providerPaymentId: outcome.providerPaymentId ?? row.providerPaymentId,
      updatedAt: now,
    })
    .where(eq(payments.id, row.id));
  if (outcome.status === 'approved' && row.orderId) {
    await recordEvent(db, row.orderId, 'payment', now, {
      detail: `${row.currency} ${(row.amountCents / 100).toFixed(2)} ${method}`,
    });
    await notify(env, row.businessId, { type: 'order', orderId: row.orderId });
  }
  if (row.kind === 'subscription') {
    await db
      .update(businesses)
      .set({
        subscriptionState: outcome.status === 'approved' ? 'active' : 'inactive',
        subscriptionPaidUntil: outcome.status === 'approved' ? now + 30 * DAY : null,
      })
      .where(eq(businesses.id, row.businessId));
  }
}

type SubscriptionResult =
  | { ok: true; url: string; paymentId: string }
  | { ok: false; error: 'not_configured' | 'provider_failed' };

/** Starts the monthly subscription through the configured provider's hosted checkout. */
export async function startSubscription(
  db: AppDb,
  env: Env,
  businessId: string,
  payerEmail: string,
  now: number,
): Promise<SubscriptionResult> {
  const settings = paymentSettings(env);
  if (!settings || settings.subscriptionCents <= 0) return { ok: false, error: 'not_configured' };
  const id = newId();
  const backUrl = `${env.APP_URL}/app`;
  try {
    const charge =
      settings.provider === 'mercadopago'
        ? await mp.createPreapproval(mp.mercadoPagoConfig(env)!, {
            reason: 'RotaNow — plano mensal de operação',
            amountCents: settings.subscriptionCents,
            payerEmail,
            backUrl,
            externalReference: id,
            currency: settings.currency,
          })
        : await stripe.createSubscriptionSession(stripe.stripeConfig(env)!, {
            priceId: settings.stripePriceId,
            reference: id,
            successUrl: backUrl,
            cancelUrl: backUrl,
          });
    await db.insert(payments).values({
      id,
      businessId,
      orderId: null,
      kind: 'subscription',
      provider: settings.provider,
      providerRef: charge.id,
      status: 'pending',
      method: 'unknown',
      installments: 1,
      amountCents: settings.subscriptionCents,
      currency: settings.currency,
      checkoutUrl: charge.url,
      pixCode: null,
      providerPaymentId: null,
      createdAt: now,
      updatedAt: now,
    });
    return { ok: true, url: charge.url, paymentId: id };
  } catch {
    return { ok: false, error: 'provider_failed' };
  }
}

/** Removes the payments of a deleted business (children before parents). */
export const deleteBusinessPayments = (db: AppDb, businessId: string) =>
  db.delete(payments).where(eq(payments.businessId, businessId));

export async function subscriptionOf(db: AppDb, businessId: string) {
  const business = await db
    .select({ state: businesses.subscriptionState, paidUntil: businesses.subscriptionPaidUntil })
    .from(businesses)
    .where(eq(businesses.id, businessId))
    .get();
  const last = await db
    .select({
      id: payments.id,
      status: payments.status,
      checkoutUrl: payments.checkoutUrl,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .where(and(eq(payments.businessId, businessId), eq(payments.kind, 'subscription')))
    .orderBy(sql`${payments.createdAt} desc`)
    .limit(1)
    .get();
  return {
    state: business?.state ?? 'inactive',
    paidUntil: business?.paidUntil ?? null,
    lastCheckoutUrl: last?.status === 'pending' ? (last.checkoutUrl ?? null) : null,
  };
}

export const paymentEventsOf = (db: AppDb, orderId: string) =>
  db.select().from(payments).where(eq(payments.orderId, orderId)).orderBy(payments.createdAt);
