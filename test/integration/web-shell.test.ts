import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptProposal,
  assign,
  call,
  createTestApp,
  newCourier,
  newOrder,
  signUp,
  type TestApp,
} from '../helpers/app';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp({ OSRM_BASE_URL: 'http://127.0.0.1:1' });
  t.env.ASSETS = {
    fetch: async (request: Request) => new Response(new URL(request.url).pathname),
  } as Fetcher;
});
afterAll(() => t.dispose());

describe('web app shell', () => {
  it('publishes map styles and the courier app link without a session', async () => {
    const res = await call(t, 'GET', '/api/config');
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({
      mapStyleUrl: expect.stringContaining('openfreemap.org'),
      mapStyleDarkUrl: expect.stringContaining('openfreemap.org'),
      courierAppUrl: null,
      subscription: null,
    });
  });

  it('asks for a session before serving the Command Center and serves it after', async () => {
    const anonymous = await call(t, 'GET', '/app?panel=team');
    expect(anonymous.status).toBe(302);
    expect(anonymous.headers.get('location')).toBe('/login?next=%2Fapp%3Fpanel%3Dteam');
    const account = await signUp(t);
    const signedIn = await call(t, 'GET', '/app', { cookie: account.cookie });
    expect(signedIn.status).toBe(200);
    expect(signedIn.text).toBe('/');
  });

  it('keeps the addresses of the previous front end working', async () => {
    for (const [from, to] of [
      ['/painel', '/app'],
      ['/entrar.html', '/login'],
      ['/historico.html', '/app?panel=history'],
      ['/equipe.html', '/app?panel=team'],
    ]) {
      const res = await call(t, 'GET', from!);
      expect([res.status, res.headers.get('location')], from).toEqual([302, to]);
    }
  });
});

describe('public tracking for the recipient', () => {
  it('shows the delivery code and a route only while the order is open', async () => {
    const account = await signUp(t);
    const courier = await newCourier(t, account);
    const order = await newOrder(t, account);
    await assign(t, account, order.id, courier.id);
    await call(t, 'POST', '/api/courier/positions', {
      token: courier.token,
      body: { points: [{ id: crypto.randomUUID(), lat: -22.9, lng: -43.17, at: Date.now() }] },
    });
    const detail = await call(t, 'GET', `/api/orders/${order.id}`, { cookie: account.cookie });
    const token = (detail.json as unknown as { order: { publicToken: string } }).order.publicToken;

    const open = await call(t, 'GET', `/api/track/${token}`);
    expect(open.json).toMatchObject({
      deliveryCode: order.code,
      pickup: { name: expect.any(String) },
    });
    expect((await call(t, 'GET', `/api/track/${token}/route`)).json).toMatchObject({ route: null });
    for (const step of ['pickup', 'en-route-dropoff'])
      await call(t, 'POST', `/api/courier/orders/${order.id}/${step}`, { token: courier.token });
    const route = await call(t, 'GET', `/api/track/${token}/route`);
    const { geometry } = (
      route.json as unknown as { route: { geometry: { coordinates: unknown[] } } }
    ).route;
    expect(geometry.coordinates.length).toBeGreaterThanOrEqual(2);

    await call(t, 'POST', `/api/orders/${order.id}/cancel`, { cookie: account.cookie });
    expect((await acceptProposal(t, courier)).status).toBe(200);
    const closed = await call(t, 'GET', `/api/track/${token}`);
    expect(closed.text).not.toContain(order.code);
    expect((await call(t, 'GET', `/api/track/${token}/route`)).json).toMatchObject({ route: null });
    expect((await call(t, 'GET', '/api/track/unknown/route')).status).toBe(404);
  });

  it('never leaves the delivery code in the account export', async () => {
    const account = await signUp(t);
    const order = await newOrder(t, account);
    const exported = await call(t, 'GET', '/api/account/export', { cookie: account.cookie });
    expect(exported.status).toBe(200);
    expect(exported.text).not.toContain('recipientCode');
    expect(exported.text).not.toContain(`"${order.code}"`);
  });
});
