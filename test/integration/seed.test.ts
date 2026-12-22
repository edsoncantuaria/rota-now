import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDb } from '../../src/db/client';
import { seedDemo } from '../../src/seed/demo';
import { call, createTestApp, type TestApp } from '../helpers/app';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.dispose());

describe('demo seed', () => {
  it('creates Rio orders in several states with couriers, chat and a POD', async () => {
    const seeded = await seedDemo(getDb(t.env.DB), Date.now());
    const login = await call(t, 'POST', '/api/auth/login', {
      body: { email: seeded.email, password: seeded.password },
      ip: '10.120.0.1',
    });
    expect(login.status).toBe(200);
    const queue = await call(t, 'GET', '/api/orders', { cookie: login.cookie });
    expect(queue.status).toBe(200);
    const data = queue.json as unknown as {
      orders: { status: string; publicToken: string; trackPath: string }[];
      couriers: { name: string }[];
    };
    expect(data.orders.length).toBeGreaterThanOrEqual(15);
    const statuses = new Set(data.orders.map((o) => o.status));
    for (const status of [
      'pending',
      'assigned',
      'en_route_pickup',
      'picked_up',
      'en_route_dropoff',
      'arrived',
      'delivered',
      'failed',
    ])
      expect(statuses.has(status)).toBe(true);
    expect(data.orders.every((o) => !!o.publicToken && o.trackPath.startsWith('/track/'))).toBe(
      true,
    );
    expect(data.couriers.length).toBeGreaterThanOrEqual(4);

    const counts = async (table: string) =>
      (await t.db.prepare(`select count(*) as n from ${table}`).first<{ n: number }>())?.n ?? 0;
    expect(await counts('pods')).toBe(1);
    expect(await counts('chat_messages')).toBeGreaterThanOrEqual(2);
    expect(await counts('occurrences')).toBe(1);
    expect(await counts('risk_zones')).toBeGreaterThan(0);
    expect(await counts('risk_events')).toBeGreaterThanOrEqual(2);
    const stores = await call(t, 'GET', '/api/stores', { cookie: login.cookie });
    const storeRows = (stores.json as { stores: { lat: number; lng: number; address: string }[] })
      .stores;
    expect(storeRows.every((s) => s.address.includes('Rio de Janeiro'))).toBe(true);
    expect(storeRows.every((s) => s.lat < -22 && s.lat > -23 && s.lng < -43 && s.lng > -44)).toBe(
      true,
    );

    const firstDelivered = data.orders.find((o) => o.status === 'delivered');
    expect(firstDelivered).toBeTruthy();
    const track = await call(t, 'GET', `/api/track/${firstDelivered?.publicToken}`);
    expect(track.status).toBe(200);
    expect(track.json).toMatchObject({ status: 'delivered', position: null });
  });
});
