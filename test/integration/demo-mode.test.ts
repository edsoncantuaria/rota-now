import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, createTestApp, type TestApp } from '../helpers/app';

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp({
    SEED_DEMO: '1',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: '1',
    SMTP_FROM: 'RotaNow <no-reply@rotanow.test>',
    PAYMENT_PROVIDER: 'mercadopago',
    DELIVERY_FEE_CENTS: '900',
    MERCADOPAGO_ACCESS_TOKEN: 'token',
    MERCADOPAGO_API_URL: 'http://127.0.0.1:1',
  });
});
afterAll(() => t.dispose());

describe('demo mode', () => {
  it('announces itself publicly and signs in with one click', async () => {
    const config = await call(t, 'GET', '/api/config');
    expect(config.json).toMatchObject({ demo: true, subscription: null });
    const login = await call(t, 'POST', '/api/auth/demo', { ip: '10.50.0.1' });
    expect(login.status).toBe(200);
    expect(login.headers.get('set-cookie')).toContain('HttpOnly');
    const queue = await call(t, 'GET', '/api/orders', { cookie: login.cookie });
    expect(queue.status).toBe(200);
    const orders = (queue.json as { orders: unknown[] }).orders;
    expect(orders.length).toBeGreaterThanOrEqual(15);
  });

  it('seeds the risk layer with zones and live events', async () => {
    const login = await call(t, 'POST', '/api/auth/demo', { ip: '10.50.0.2' });
    const events = await call(t, 'GET', '/api/risk/events/active', { cookie: login.cookie });
    expect((events.json as { events: unknown[] }).events.length).toBeGreaterThanOrEqual(2);
    const area = await call(t, 'GET', '/api/risk/zones?bbox=-43.3,-23,-43.1,-22.8', {
      cookie: login.cookie,
    });
    expect(area.status).toBe(200);
    expect((area.json as { zones: unknown[] }).zones.length).toBeGreaterThan(0);
  });

  it('keeps e-mail and charges off and blocks demo account changes', async () => {
    const login = await call(t, 'POST', '/api/auth/demo', { ip: '10.50.0.3' });
    const forgot = await call(t, 'POST', '/api/auth/forgot', {
      body: { email: 'demo@rotanow.test' },
      ip: '10.50.0.4',
    });
    expect(forgot.status).toBe(503);
    expect(forgot.json).toMatchObject({ error: 'email_unavailable' });
    const reset = await call(t, 'POST', '/api/auth/reset', {
      body: { token: 'x'.repeat(32), password: 'another-password' },
    });
    expect(reset.status).toBe(403);
    expect(reset.json).toMatchObject({ error: 'demo_forbidden' });
    const remove = await call(t, 'POST', '/api/account/delete', {
      cookie: login.cookie,
      body: { password: 'demo-rotanow-2026' },
    });
    expect(remove.status).toBe(403);
    expect(remove.json).toMatchObject({ error: 'demo_forbidden' });
    const queue = await call(t, 'GET', '/api/orders', { cookie: login.cookie });
    const orderId = (queue.json as { orders: { id: string }[] }).orders[0]?.id ?? '';
    const charge = await call(t, 'POST', `/api/payments/orders/${orderId}`, {
      cookie: login.cookie,
      body: { method: 'pix' },
    });
    expect(charge.status).toBe(503);
    expect(charge.json).toMatchObject({ error: 'payments_disabled' });
    const subscription = await call(t, 'GET', '/api/payments/subscription', {
      cookie: login.cookie,
    });
    expect(subscription.status).toBe(503);
  });

  it('is off in a normal deployment', async () => {
    const normal = await createTestApp();
    try {
      const config = await call(normal, 'GET', '/api/config');
      expect(config.json).toMatchObject({ demo: false });
      expect((await call(normal, 'POST', '/api/auth/demo')).status).toBe(404);
    } finally {
      await normal.dispose();
    }
  });

  it('survives concurrent first requests with a single demo business', async () => {
    const fresh = await createTestApp({ SEED_DEMO: '1' });
    try {
      const replies = await Promise.all(
        Array.from({ length: 6 }, (_, i) =>
          call(fresh, 'POST', '/api/auth/demo', { ip: `10.51.0.${i + 1}` }),
        ),
      );
      expect(replies.every((reply) => reply.status === 200)).toBe(true);
      const row = await fresh.db
        .prepare('select count(*) as n from businesses')
        .first<{ n: number }>();
      expect(row?.n).toBe(1);
      const owners = await fresh.db
        .prepare('select count(*) as n from users')
        .first<{ n: number }>();
      expect(owners?.n).toBe(1);
    } finally {
      await fresh.dispose();
    }
  });
});
