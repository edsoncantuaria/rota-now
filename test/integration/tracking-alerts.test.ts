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
  t = await createTestApp();
});
afterAll(() => t.dispose());

const courierPost = (token: string, path: string, body: unknown = {}) =>
  call(t, 'POST', `/api/courier${path}`, { token, body });

async function storesOf(cookie: string) {
  const queue = await call(t, 'GET', '/api/orders', { cookie });
  return (queue.json as { stores: { id: string; name: string; lat: number; lng: number }[] })
    .stores;
}

const detailOf = async (cookie: string, id: string) =>
  (await call(t, 'GET', `/api/orders/${id}`, { cookie })).json as unknown as {
    order: {
      status: string;
      storedStatus: string;
      publicToken: string;
      slaState: string;
      events: { type: string }[];
      courier: { id: string } | null;
    };
  };

describe('geofencing from GPS positions', () => {
  it('records arrived_pickup and arrived_dropoff idempotently and emits events', async () => {
    const account = await signUp(t);
    const [store] = await storesOf(account.cookie);
    if (!store) throw new Error('missing store');
    const order = await newOrder(t, account, {
      destLat: -22.905,
      destLng: -43.1755,
    });
    const courier = await newCourier(t, account, 'Léa Monteiro');
    await assign(t, account, order.id, courier.id);

    const atStore = { lat: store.lat, lng: store.lng };
    const atDest = { lat: -22.905, lng: -43.1755 };
    for (let i = 0; i < 2; i += 1) {
      const sent = await courierPost(courier.token, '/positions', {
        points: [{ id: crypto.randomUUID(), ...atStore, at: Date.now() + i }],
      });
      expect(sent.status).toBe(200);
    }
    let detail = await detailOf(account.cookie, order.id);
    expect(detail.order.events.filter((e) => e.type === 'arrived_pickup')).toHaveLength(1);
    expect(t.events.some((e) => e.event.type === 'geofence')).toBe(true);
    const alerts = await call(t, 'GET', '/api/alerts?type=geofence', { cookie: account.cookie });
    expect(
      (alerts.json as { alerts: { orderId: string }[] }).alerts.some((a) => a.orderId === order.id),
    ).toBe(true);

    expect((await courierPost(courier.token, `/orders/${order.id}/pickup`)).status).toBe(200);
    for (let i = 0; i < 2; i += 1) {
      const sent = await courierPost(courier.token, '/positions', {
        points: [{ id: crypto.randomUUID(), ...atDest, at: Date.now() + i }],
      });
      expect(sent.status).toBe(200);
    }
    detail = await detailOf(account.cookie, order.id);
    expect(detail.order.storedStatus).toBe('arrived');
    expect(detail.order.events.filter((e) => e.type === 'arrived_dropoff')).toHaveLength(1);
    expect(detail.order.events.filter((e) => e.type === 'arrived')).toHaveLength(0);
  });
});

describe('public tracking and privacy', () => {
  it('shows live position only while active and never leaks phones or other orders', async () => {
    const account = await signUp(t);
    const [store] = await storesOf(account.cookie);
    if (!store) throw new Error('missing store');
    const order = await newOrder(t, account, {
      customer: 'Sofia Almeida',
      customerPhone: '21999990000',
      address: 'R. do Ouvidor, 77, Centro, Rio de Janeiro',
      destLat: -22.905,
      destLng: -43.1755,
    });
    const other = await newOrder(t, account, {
      customer: 'Outro Cliente Secreto',
      address: 'R. Secreta Outro Cliente, 999',
      destLat: -22.9101,
      destLng: -43.1801,
    });
    const courier = await newCourier(t, account, 'Marco Vieira');
    await assign(t, account, order.id, courier.id);
    expect((await courierPost(courier.token, `/orders/${order.id}/pickup`)).status).toBe(200);
    await courierPost(courier.token, '/positions', {
      points: [{ id: crypto.randomUUID(), lat: -22.906, lng: -43.176, at: Date.now() }],
    });
    const detail = await detailOf(account.cookie, order.id);
    const token = detail.order.publicToken;
    expect(token).toMatch(/^[a-f0-9]{24,}$/);

    // Collected but not yet on the way to this customer: a time window, and no driver position.
    const early = await call(t, 'GET', `/api/track/${token}`);
    expect(early.json).toMatchObject({
      liveTracking: false,
      position: null,
      etaAt: null,
      etaMin: null,
      window: { source: 'estimate' },
    });
    expect(early.text).not.toContain('-43.176,');
    expect((await call(t, 'GET', `/api/track/${token}/route`)).json).toMatchObject({ route: null });
    expect((await courierPost(courier.token, `/orders/${order.id}/en-route-dropoff`)).status).toBe(
      200,
    );

    const publicRes = await call(t, 'GET', `/api/track/${token}`);
    expect(publicRes.status).toBe(200);
    const snapshot = publicRes.json as unknown as Record<string, unknown>;
    expect(snapshot).toMatchObject({
      orderId: order.id,
      customer: 'Sofia',
      status: 'en_route_dropoff',
      liveTracking: true,
      window: null,
      courier: { name: 'Marco Vieira', vehicle: 'moto' },
      position: { lat: -22.906, lng: -43.176 },
      stopsAway: 1,
    });
    const text = publicRes.text;
    expect(text).not.toContain('21999990000');
    expect(text).not.toContain('21977776666');
    expect(text).not.toContain('Outro Cliente Secreto');
    expect(text).not.toContain('R. Secreta Outro Cliente');
    expect(text).not.toContain('customerPhone');
    expect(text).not.toContain(other.id);

    expect(
      (
        await call(t, 'POST', `/api/courier/orders/${order.id}/deliver`, {
          token: courier.token,
          body: { code: order.code, receivedBy: 'Sofia' },
        })
      ).status,
    ).toBe(200);
    const done = await call(t, 'GET', `/api/track/${token}`);
    const doneSnapshot = done.json as unknown as {
      position: unknown;
      status: string;
      receivedBy: string;
    };
    expect(doneSnapshot.position).toBeNull();
    expect(doneSnapshot.status).toBe('delivered');
    expect(doneSnapshot.receivedBy).toBe('Sofia');

    await assign(t, account, other.id, courier.id);
    await courierPost(courier.token, `/orders/${other.id}/pickup`);
    await courierPost(courier.token, '/positions', {
      points: [{ id: crypto.randomUUID(), lat: -22.91, lng: -43.18, at: Date.now() }],
    });
    const otherDetail = await detailOf(account.cookie, other.id);
    expect(
      (await call(t, 'POST', `/api/orders/${other.id}/cancel`, { cookie: account.cookie })).status,
    ).toBe(202);
    expect((await acceptProposal(t, courier)).status).toBe(200);
    const canceled = await call(t, 'GET', `/api/track/${otherDetail.order.publicToken}`);
    expect((canceled.json as { position: unknown; status: string }).position).toBeNull();
    expect((canceled.json as { status: string }).status).toBe('canceled');
    expect((await call(t, 'GET', '/api/track/not-a-real-token')).status).toBe(404);
  });
});

describe('ETA, SLA alerts and alert actions', () => {
  it('raises sla_risk from a moving position, late after due, acknowledges and reassigns', async () => {
    const account = await signUp(t);
    const [store] = await storesOf(account.cookie);
    if (!store) throw new Error('missing store');
    const dueAt = Date.now() + 90_000;
    const order = await newOrder(t, account, {
      destLat: -22.9689,
      destLng: -43.1865,
      dueAt,
    });
    const courier = await newCourier(t, account, 'Núbia Salles');
    await assign(t, account, order.id, courier.id);
    await courierPost(courier.token, `/orders/${order.id}/pickup`);
    const position = await courierPost(courier.token, '/positions', {
      points: [{ id: crypto.randomUUID(), lat: store.lat, lng: store.lng, at: Date.now() }],
    });
    expect(position.status).toBe(200);

    const detail = await detailOf(account.cookie, order.id);
    expect(detail.order.slaState).toBe('sla_risk');
    const risk = await call(t, 'GET', '/api/alerts?type=sla_risk', { cookie: account.cookie });
    const riskAlerts = (risk.json as { alerts: { id: string; orderId: string; status: string }[] })
      .alerts;
    const riskAlert = riskAlerts.find((a) => a.orderId === order.id);
    expect(riskAlert).toBeTruthy();
    expect(t.events.some((e) => e.event.type === 'alert')).toBe(true);

    await t.db
      .prepare('update orders set due_at = ? where id = ?')
      .bind(Date.now() - 120_000, order.id)
      .run();
    const scan = await call(t, 'POST', '/api/alerts/scan', { cookie: account.cookie });
    expect(scan.status).toBe(200);
    const lateList = await call(t, 'GET', '/api/alerts?type=late', { cookie: account.cookie });
    const lateAlert = (
      lateList.json as { alerts: { id: string; orderId: string; status: string }[] }
    ).alerts.find((a) => a.orderId === order.id);
    expect(lateAlert).toBeTruthy();

    const ack = await call(t, 'POST', `/api/alerts/${riskAlert?.id}/acknowledge`, {
      cookie: account.cookie,
    });
    expect(ack.status).toBe(200);
    expect(ack.json).toMatchObject({ alert: { status: 'acknowledged' } });
    expect(t.events.some((e) => e.event.type === 'alert_update')).toBe(true);

    const replacement = await newCourier(t, account, 'Otto Nogueira');
    const reassigned = await call(t, 'POST', `/api/alerts/${lateAlert?.id}/reassign`, {
      cookie: account.cookie,
      body: { courierId: replacement.id },
    });
    // The driver carrying the load decides; the alert stays open until then.
    expect(reassigned.status).toBe(202);
    expect((await detailOf(account.cookie, order.id)).order.courier?.id).toBe(courier.id);
    expect((await acceptProposal(t, courier)).status).toBe(200);
    const late = await call(t, 'GET', '/api/alerts?type=late', { cookie: account.cookie });
    expect(late.json).toMatchObject({ alerts: [{ id: lateAlert?.id, status: 'resolved' }] });
    const after = await detailOf(account.cookie, order.id);
    expect(after.order.courier?.id).toBe(replacement.id);
  });

  it('detects a stopped courier on the scheduled scan', async () => {
    const account = await signUp(t);
    const order = await newOrder(t, account);
    const courier = await newCourier(t, account, 'Paula Teixeira');
    await assign(t, account, order.id, courier.id);
    const scan = await call(t, 'POST', '/api/alerts/scan', { cookie: account.cookie });
    expect(scan.status).toBe(200);
    const list = await call(t, 'GET', '/api/alerts?type=courier_stopped', {
      cookie: account.cookie,
    });
    const alerts = (list.json as { alerts: { courierId: string; type: string }[] }).alerts;
    expect(alerts.some((a) => a.courierId === courier.id)).toBe(true);
  });
});

describe('global search', () => {
  it('finds orders, couriers and stores inside the organization only', async () => {
    const account = await signUp(t);
    const order = await newOrder(t, account, { customer: 'Zilda Medeiros' });
    const courier = await newCourier(t, account, 'Zeca Mendonça');
    for (const [q, group] of [
      ['Zilda', 'orders'],
      ['Zeca', 'couriers'],
      ['CD', 'stores'],
    ] as const) {
      const res = await call(t, 'GET', `/api/search?q=${encodeURIComponent(q)}`, {
        cookie: account.cookie,
      });
      expect(res.status).toBe(200);
      expect((res.json as Record<string, unknown[]>)[group]?.length).toBeGreaterThan(0);
    }
    const other = await signUp(t);
    const hidden = await call(t, 'GET', '/api/search?q=Zilda', { cookie: other.cookie });
    expect((hidden.json as { orders: unknown[] }).orders).toEqual([]);
    const empty = await call(t, 'GET', '/api/search?q=', { cookie: account.cookie });
    expect(empty.json).toMatchObject({ orders: [], couriers: [], stores: [] });
    expect(order.id).toBeTruthy();
    expect(courier.id).toBeTruthy();
  });
});
