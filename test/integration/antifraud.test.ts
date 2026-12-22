/* GPS anti-fraud end to end: signals on the courier endpoints, one alert per episode,
 * the badge data on the board and the blocked delivery; also the B2B fleet types. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assign,
  call,
  createTestApp,
  newCourier,
  newOrder,
  signUp,
  type TestApp,
} from '../helpers/app';

const RIO = { lat: -22.9068, lng: -43.1729 };

describe('GPS anti-fraud', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ GEO_TEST_HEADERS: '1' });
  });
  afterAll(() => t.dispose());

  const send = (token: string, extra: Record<string, unknown> = {}, ipAt = RIO, country = 'BR') =>
    call(t, 'POST', '/api/courier/positions', {
      token,
      body: { points: [{ id: crypto.randomUUID(), ...RIO, at: Date.now(), ...extra }] },
      headers: {
        'x-test-ip-lat': String(ipAt.lat),
        'x-test-ip-lng': String(ipAt.lng),
        'x-test-ip-country': country,
      },
    });

  const flagsOf = async (cookie: string, id: string) => {
    const res = await call(t, 'GET', '/api/couriers', { cookie });
    const { couriers } = res.json as unknown as {
      couriers: { id: string; gpsFlags: string[] }[];
    };
    return couriers.find((c) => c.id === id)?.gpsFlags;
  };

  const fraudAlerts = async (cookie: string) => {
    const res = await call(t, 'GET', '/api/alerts', { cookie });
    const { alerts } = res.json as unknown as { alerts: { type: string }[] };
    return alerts.filter((a) => a.type === 'gps_fraud').length;
  };

  it('raises one alert per episode and blocks delivery while the location is simulated', async () => {
    const account = await signUp(t);
    const courier = await newCourier(t, account);
    const order = await newOrder(t, account);
    await assign(t, account, order.id, courier.id);
    await call(t, 'POST', `/api/courier/orders/${order.id}/pickup`, { token: courier.token });

    for (let i = 0; i < 3; i += 1)
      expect((await send(courier.token, { isMocked: true })).status).toBe(200);
    expect(await flagsOf(account.cookie, courier.id)).toEqual(['mock_gps']);
    expect(await fraudAlerts(account.cookie)).toBe(1);

    const blocked = await call(t, 'POST', `/api/courier/orders/${order.id}/deliver`, {
      token: courier.token,
      body: { code: order.code },
    });
    expect(blocked.status).toBe(409);
    expect(blocked.json).toMatchObject({ error: 'mock_gps' });

    await send(courier.token, { isMocked: false, accuracyM: 8, provider: 'gps' });
    expect(await flagsOf(account.cookie, courier.id)).toEqual([]);
    const done = await call(t, 'POST', `/api/courier/orders/${order.id}/deliver`, {
      token: courier.token,
      body: { code: order.code },
    });
    expect(done.status).toBe(200);
  });

  it('flags a connection from another country', async () => {
    const account = await signUp(t);
    const courier = await newCourier(t, account);
    await send(courier.token, {}, { lat: 38.72, lng: -9.14 }, 'PT');
    expect(await flagsOf(account.cookie, courier.id)).toEqual(['ip_mismatch']);
  });

  it('accepts every fleet type and keeps legacy bikes readable', async () => {
    const account = await signUp(t);
    for (const vehicle of ['truck', 'van', 'car', 'moto', 'bike']) {
      const res = await call(t, 'POST', '/api/couriers', {
        cookie: account.cookie,
        body: { name: `Driver ${vehicle}`, phone: '+351 912 345 678', vehicle },
      });
      expect([vehicle, res.status]).toEqual([vehicle, 201]);
    }
    const bad = await call(t, 'POST', '/api/couriers', {
      cookie: account.cookie,
      body: { name: 'Driver boat', phone: '21977776666', vehicle: 'boat' },
    });
    expect(bad.status).toBe(400);
  });
});
