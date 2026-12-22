/* Payments end to end at the service level: charge, partial payment, signed webhooks (Mercado
 * Pago and Stripe) and subscription, against local provider doubles (tests only). */
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, createTestApp, newOrder, signUp, type TestApp } from '../helpers/app';
import {
  createMercadoPagoDouble,
  createStripeDouble,
  mercadoPagoSignature,
  stripeSignature,
} from '../helpers/provider-double';

const listen = (server: Server) =>
  new Promise<number>((done) =>
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      done(typeof address === 'object' && address ? address.port : 0);
    }),
  );

describe('payments with Mercado Pago', () => {
  let t: TestApp;
  let api: number;
  const SECRET = 'mp-webhook-secret';
  let double: ReturnType<typeof createMercadoPagoDouble>;

  beforeAll(async () => {
    double = createMercadoPagoDouble();
    api = await listen(double.server);
    t = await createTestApp({
      PAYMENT_PROVIDER: 'mercadopago',
      DELIVERY_FEE_CENTS: '900',
      SUBSCRIPTION_PRICE_CENTS: '4990',
      CURRENCY: 'BRL',
      MERCADOPAGO_ACCESS_TOKEN: 'APP_USR-test-token',
      MERCADOPAGO_API_URL: `http://127.0.0.1:${api}`,
      MERCADOPAGO_WEBHOOK_SECRET: SECRET,
    });
  });
  afterAll(() => t.dispose());

  it('charges the fee with Pix and the signed webhook marks the order paid', async () => {
    const account = await signUp(t);
    const order = await newOrder(t, account);
    const charge = await call(t, 'POST', `/api/payments/orders/${order.id}`, {
      cookie: account.cookie,
      body: { method: 'pix' },
    });
    expect(charge.status).toBe(201);
    const payment = (charge.json as { payment: { id: string; pixCode: string; status: string } })
      .payment;
    expect(payment.status).toBe('pending');
    expect(payment.pixCode).toBe('000201PIXROTANOW');

    double.setPayment('mp-pix-1', {
      status: 'approved',
      external_reference: payment.id,
      transaction_amount: 9,
      payment_method_id: 'pix',
      installments: 1,
    });
    const body = JSON.stringify({ type: 'payment', data: { id: 'mp-pix-1' } });
    const hook = await call(t, 'POST', `/api/webhooks/mercadopago?data.id=mp-pix-1&type=payment`, {
      raw: body,
      headers: {
        'x-signature': mercadoPagoSignature(SECRET, 'mp-pix-1', 'req-1'),
        'x-request-id': 'req-1',
      },
    });
    expect(hook.status).toBe(200);

    const detail = await call(t, 'GET', `/api/orders/${order.id}`, { cookie: account.cookie });
    const settled = (
      detail.json as {
        order: { paidCents: number; payments: { status: string }[]; events: { type: string }[] };
      }
    ).order;
    expect(settled.paidCents).toBe(900);
    expect(settled.payments[0]?.status).toBe('approved');
    expect(settled.events.some((e) => e.type === 'payment')).toBe(true);
  });

  it('rejects unsigned and tampered webhooks before touching any resource', async () => {
    const body = JSON.stringify({ type: 'payment', data: { id: 'mp-pix-1' } });
    const unsigned = await call(t, 'POST', '/api/webhooks/mercadopago?type=payment', { raw: body });
    expect(unsigned.status).toBe(401);
    const tampered = await call(t, 'POST', '/api/webhooks/mercadopago?type=payment', {
      raw: body,
      headers: {
        'x-signature': mercadoPagoSignature('wrong-secret', 'mp-pix-1', 'req-1'),
        'x-request-id': 'req-1',
      },
    });
    expect(tampered.status).toBe(401);
  });

  it('accepts a partial payment now and the rest later, then refuses to overcharge', async () => {
    const account = await signUp(t);
    const order = await newOrder(t, account);
    const first = await call(t, 'POST', `/api/payments/orders/${order.id}`, {
      cookie: account.cookie,
      body: { method: 'pix', amountCents: 400 },
    });
    expect(first.status).toBe(201);
    const firstId = (first.json as { payment: { id: string } }).payment.id;
    double.setPayment('mp-part-1', {
      status: 'approved',
      external_reference: firstId,
      transaction_amount: 4,
      payment_method_id: 'pix',
    });
    await call(t, 'POST', '/api/webhooks/mercadopago?data.id=mp-part-1&type=payment', {
      raw: JSON.stringify({ type: 'payment', data: { id: 'mp-part-1' } }),
      headers: {
        'x-signature': mercadoPagoSignature(SECRET, 'mp-part-1', 'r'),
        'x-request-id': 'r',
      },
    });
    const afterFirst = await call(t, 'GET', `/api/orders/${order.id}`, { cookie: account.cookie });
    expect((afterFirst.json as { order: { paidCents: number } }).order.paidCents).toBe(400);

    const over = await call(t, 'POST', `/api/payments/orders/${order.id}`, {
      cookie: account.cookie,
      body: { method: 'pix', amountCents: 600 },
    });
    expect(over.status).toBe(400);
    const rest = await call(t, 'POST', `/api/payments/orders/${order.id}`, {
      cookie: account.cookie,
      body: { method: 'pix' },
    });
    expect(rest.status).toBe(201);
    const restId = (rest.json as { payment: { id: string } }).payment.id;
    double.setPayment('mp-part-2', {
      status: 'approved',
      external_reference: restId,
      transaction_amount: 5,
      payment_method_id: 'pix',
    });
    await call(t, 'POST', '/api/webhooks/mercadopago?data.id=mp-part-2&type=payment', {
      raw: JSON.stringify({ type: 'payment', data: { id: 'mp-part-2' } }),
      headers: {
        'x-signature': mercadoPagoSignature(SECRET, 'mp-part-2', 'r'),
        'x-request-id': 'r',
      },
    });
    const settled = await call(t, 'GET', `/api/orders/${order.id}`, { cookie: account.cookie });
    expect((settled.json as { order: { paidCents: number } }).order.paidCents).toBe(900);
    const again = await call(t, 'POST', `/api/payments/orders/${order.id}`, {
      cookie: account.cookie,
      body: { method: 'pix' },
    });
    expect(again.status).toBe(400);
  });

  it('charges by card through the hosted checkout with up to 12 installments', async () => {
    const account = await signUp(t);
    const order = await newOrder(t, account);
    const charge = await call(t, 'POST', `/api/payments/orders/${order.id}`, {
      cookie: account.cookie,
      body: { method: 'card', installments: 12 },
    });
    expect(charge.status).toBe(201);
    const payment = (charge.json as { payment: { id: string; checkoutUrl: string | null } })
      .payment;
    expect(payment.checkoutUrl).toContain('https://mp.test/checkout/');
    expect(double.created.some((c) => c.endpoint === 'preference')).toBe(true);

    const pixWithInstallments = await call(t, 'POST', `/api/payments/orders/${order.id}`, {
      cookie: account.cookie,
      body: { method: 'pix', installments: 3 },
    });
    expect(pixWithInstallments.status).toBe(400);
  });

  it('answers 503 when no provider is configured', async () => {
    const bare = await createTestApp();
    try {
      const account = await signUp(bare);
      const order = await newOrder(bare, account);
      const res = await call(bare, 'POST', `/api/payments/orders/${order.id}`, {
        cookie: account.cookie,
        body: { method: 'pix' },
      });
      expect(res.status).toBe(503);
      expect(res.json).toMatchObject({ error: 'payments_disabled' });
    } finally {
      await bare.dispose();
    }
  });

  it('starts the subscription and the webhook activates it', async () => {
    const account = await signUp(t);
    const start = await call(t, 'POST', '/api/payments/subscription', { cookie: account.cookie });
    expect(start.status).toBe(201);
    expect((start.json as { url: string }).url).toContain('https://mp.test/subscription/');
    double.setPayment('mp-pre-1', { status: 'approved', external_reference: 'pre-1' });
    const hook = await call(t, 'POST', '/api/webhooks/mercadopago?type=subscription_preapproval', {
      raw: JSON.stringify({ type: 'subscription_preapproval', data: { id: 'pre-1' } }),
      headers: {
        'x-signature': mercadoPagoSignature(SECRET, 'pre-1', 'req-2'),
        'x-request-id': 'req-2',
      },
    });
    expect(hook.status).toBe(200);
    const state = await call(t, 'GET', '/api/payments/subscription', { cookie: account.cookie });
    expect((state.json as { state: string }).state).toBe('active');
    expect(state.status).toBe(200);
  });
});

describe('payments with Stripe', () => {
  let t: TestApp;
  const SECRET = 'whsec_stripe';
  let double: ReturnType<typeof createStripeDouble>;

  beforeAll(async () => {
    double = createStripeDouble();
    const api = await listen(double.server);
    t = await createTestApp({
      PAYMENT_PROVIDER: 'stripe',
      DELIVERY_FEE_CENTS: '900',
      SUBSCRIPTION_PRICE_CENTS: '4990',
      STRIPE_SECRET_KEY: 'sk_test',
      STRIPE_API_URL: `http://127.0.0.1:${api}`,
      STRIPE_WEBHOOK_SECRET: SECRET,
      STRIPE_SUBSCRIPTION_PRICE_ID: 'price_1',
    });
  });
  afterAll(() => t.dispose());

  const postWebhook = async (
    payload: { type: string; data: { object: Record<string, unknown> } },
    reference?: string,
  ) => {
    const object = {
      ...payload.data.object,
      ...(reference ? { client_reference_id: reference } : {}),
    };
    const raw = JSON.stringify({ type: payload.type, data: { object } });
    return call(t, 'POST', '/api/webhooks/stripe', {
      raw,
      headers: { 'stripe-signature': stripeSignature(SECRET, raw) },
    });
  };

  it('creates a Pix session and the webhook settles it', async () => {
    const account = await signUp(t);
    const order = await newOrder(t, account);
    const charge = await call(t, 'POST', `/api/payments/orders/${order.id}`, {
      cookie: account.cookie,
      body: { method: 'pix' },
    });
    expect(charge.status).toBe(201);
    const payment = (charge.json as { payment: { id: string; checkoutUrl: string } }).payment;
    expect(payment.checkoutUrl).toContain('https://stripe.test/checkout/');

    const hook = await postWebhook(
      {
        type: 'checkout.session.completed',
        data: {
          object: { id: 'cs_1', mode: 'payment', payment_status: 'paid', amount_total: 900 },
        },
      },
      payment.id,
    );
    expect(hook.status).toBe(200);
    const detail = await call(t, 'GET', `/api/orders/${order.id}`, { cookie: account.cookie });
    expect((detail.json as { order: { paidCents: number } }).order.paidCents).toBe(900);
  });

  it('rejects a webhook signed with the wrong secret or without the header', async () => {
    const raw = JSON.stringify({
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_1', payment_status: 'paid' } },
    });
    const unsigned = await call(t, 'POST', '/api/webhooks/stripe', { raw });
    expect(unsigned.status).toBe(401);
    const wrong = await call(t, 'POST', '/api/webhooks/stripe', {
      raw,
      headers: { 'stripe-signature': stripeSignature('nope', raw) },
    });
    expect(wrong.status).toBe(401);
  });

  it('marks async failures and refunds on the payment row', async () => {
    const account = await signUp(t);
    const order = await newOrder(t, account);
    const charge = await call(t, 'POST', `/api/payments/orders/${order.id}`, {
      cookie: account.cookie,
      body: { method: 'card', installments: 3 },
    });
    const paymentId = (charge.json as { payment: { id: string } }).payment.id;
    await postWebhook(
      {
        type: 'checkout.session.async_payment_failed',
        data: { object: { id: 'cs_2', mode: 'payment', payment_status: 'unpaid' } },
      },
      paymentId,
    );
    const detail = await call(t, 'GET', `/api/orders/${order.id}`, { cookie: account.cookie });
    expect(
      (detail.json as { order: { payments: { status: string }[] } }).order.payments[0]?.status,
    ).toBe('rejected');
    await postWebhook(
      {
        type: 'checkout.session.async_payment_succeeded',
        data: { object: { id: 'cs_2', mode: 'payment', payment_status: 'paid' } },
      },
      paymentId,
    );
    await postWebhook(
      { type: 'charge.refunded', data: { object: { id: 'ch_1', amount_refunded: 900 } } },
      paymentId,
    );
    const refunded = await call(t, 'GET', `/api/orders/${order.id}`, { cookie: account.cookie });
    const after = (
      refunded.json as { order: { paidCents: number; payments: { status: string }[] } }
    ).order;
    expect(after.paidCents).toBe(0);
    expect(after.payments[0]?.status).toBe('refunded');
  });

  it('activates the subscription and cancels it from the provider', async () => {
    const account = await signUp(t);
    const start = await call(t, 'POST', '/api/payments/subscription', { cookie: account.cookie });
    expect(start.status).toBe(201);
    const paymentId = (start.json as { paymentId: string }).paymentId;
    const hook = await postWebhook(
      {
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_3',
            mode: 'subscription',
            payment_status: 'paid',
            subscription: 'sub_cs_3',
          },
        },
      },
      paymentId,
    );
    expect(hook.status).toBe(200);
    const state = await call(t, 'GET', '/api/payments/subscription', { cookie: account.cookie });
    expect((state.json as { state: string }).state).toBe('active');
    const deleted = await postWebhook({
      type: 'customer.subscription.deleted',
      data: { object: { id: 'sub_cs_3', status: 'canceled' } },
    });
    expect(deleted.status).toBe(200);
    const after = await call(t, 'GET', '/api/payments/subscription', { cookie: account.cookie });
    expect((after.json as { state: string }).state).toBe('inactive');
  });
});
