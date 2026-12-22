import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assign,
  call,
  createTestApp,
  newCourier,
  newOrder,
  ORIGIN,
  signUp,
  type TestApp,
} from '../helpers/app';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.dispose());

const courierPost = (token: string, path: string, body: unknown = {}, headers = {}) =>
  call(t, 'POST', `/api/courier${path}`, { token, body, headers });

describe('order state machine', () => {
  it('walks every state, validates transitions and locks by version with 409', async () => {
    const account = await signUp(t);
    const order = await newOrder(t, account);
    const courier = await newCourier(t, account, 'Nina Duarte');
    expect((await assign(t, account, order.id, courier.id)).status).toBe(200);

    const detail = async () =>
      (await call(t, 'GET', `/api/orders/${order.id}`, { cookie: account.cookie }))
        .json as unknown as {
        order: { version: number; status: string; events: { type: string }[] };
      };
    const afterAssign = await detail();
    expect(afterAssign.order.status).toBe('assigned');
    expect(afterAssign.order.version).toBeGreaterThanOrEqual(2);

    const invalid = await call(t, 'POST', `/api/orders/${order.id}/transition`, {
      cookie: account.cookie,
      body: { to: 'delivered' },
    });
    expect(invalid.status).toBe(409);
    expect(invalid.json).toMatchObject({ error: 'invalid_state' });

    const stale = await call(t, 'POST', `/api/orders/${order.id}/transition`, {
      cookie: account.cookie,
      body: { to: 'en_route_pickup', expectedVersion: afterAssign.order.version - 1 },
    });
    expect(stale.status).toBe(409);
    expect(stale.json).toMatchObject({ error: 'conflict' });

    const moved = await call(t, 'POST', `/api/orders/${order.id}/transition`, {
      cookie: account.cookie,
      body: { to: 'en_route_pickup', expectedVersion: afterAssign.order.version },
    });
    expect(moved.status).toBe(200);
    expect((await detail()).order.status).toBe('en_route_pickup');

    expect((await courierPost(courier.token, `/orders/${order.id}/pickup`)).status).toBe(200);
    expect((await courierPost(courier.token, `/orders/${order.id}/en-route-dropoff`)).status).toBe(
      200,
    );
    expect((await courierPost(courier.token, `/orders/${order.id}/arrive`)).status).toBe(200);
    expect(
      (
        await courierPost(courier.token, `/orders/${order.id}/deliver`, {
          code: order.code,
          receivedBy: 'Portaria',
        })
      ).status,
    ).toBe(200);
    const finalDetail = await detail();
    expect(finalDetail.order.status).toBe('delivered');
    expect(finalDetail.order.events.map((e) => e.type)).toEqual([
      'created',
      'assigned',
      'en_route_pickup',
      'picked_up',
      'en_route_dropoff',
      'arrived',
      'delivered',
    ]);
  });

  it('fails an order with a reason and blocks the courier from moving it afterwards', async () => {
    const account = await signUp(t);
    const order = await newOrder(t, account);
    const courier = await newCourier(t, account, 'Aline Prado');
    await assign(t, account, order.id, courier.id);
    const failed = await courierPost(courier.token, `/orders/${order.id}/fail`, {
      reason: 'Cliente recusou a entrega',
    });
    expect(failed.status).toBe(200);
    const detail = await call(t, 'GET', `/api/orders/${order.id}`, { cookie: account.cookie });
    expect(detail.json).toMatchObject({
      order: { status: 'failed', failureReason: 'Cliente recusou a entrega' },
    });
    expect(
      (
        await call(t, 'POST', `/api/orders/${order.id}/transition`, {
          cookie: account.cookie,
          body: { to: 'canceled' },
        })
      ).status,
    ).toBe(409);
  });
});

describe('courier pairing', () => {
  it('issues an 8-char code + QR payload, records consent and revokes pairing', async () => {
    const account = await signUp(t);
    const created = await call(t, 'POST', '/api/couriers', {
      cookie: account.cookie,
      body: { name: 'Breno Lopes', phone: '21988887777', vehicle: 'moto' },
    });
    const { id } = created.json as unknown as { id: string };
    const pairing = await call(t, 'POST', `/api/couriers/${id}/pairing`, {
      cookie: account.cookie,
    });
    expect(pairing.status).toBe(200);
    const data = pairing.json as unknown as { code: string; payload: string; expiresAt: number };
    expect(data.code).toMatch(/^[A-Z0-9]{8}$/);
    expect(data.payload).toBe(
      `rotanow://pair?code=${data.code}&server=${encodeURIComponent(ORIGIN)}`,
    );
    expect(data.expiresAt).toBeGreaterThan(Date.now());

    const info = await call(t, 'GET', `/api/pair/${data.code}`);
    expect(info.status).toBe(200);
    expect(info.json).toMatchObject({ valid: true, courierName: 'Breno Lopes' });

    expect(
      (await call(t, 'DELETE', `/api/couriers/${id}/pairing`, { cookie: account.cookie })).status,
    ).toBe(200);
    expect((await call(t, 'GET', `/api/pair/${data.code}`)).status).toBe(404);
    expect(
      (
        await call(t, 'POST', '/api/courier/enroll', {
          body: { invite: data.code, consent: true, consentVersion: '1', deviceId: 'test-phone-1' },
          ip: '10.50.0.1',
        })
      ).status,
    ).toBe(400);

    const next = await call(t, 'POST', `/api/couriers/${id}/pairing`, { cookie: account.cookie });
    const nextData = next.json as unknown as { code: string };
    const withoutConsent = await call(t, 'POST', '/api/courier/enroll', {
      body: {
        invite: nextData.code,
        consent: false,
        consentVersion: '1',
        deviceId: 'test-phone-1',
      },
      ip: '10.50.0.2',
    });
    expect(withoutConsent.status).toBe(400);
    const enrolled = await call(t, 'POST', '/api/courier/enroll', {
      body: { invite: nextData.code, consent: true, consentVersion: '1', deviceId: 'test-phone-1' },
      ip: '10.50.0.3',
    });
    expect(enrolled.status).toBe(201);
    expect((enrolled.json as { token: string }).token).toBeTruthy();
    const reuse = await call(t, 'POST', '/api/courier/enroll', {
      body: { invite: nextData.code, consent: true, consentVersion: '1', deviceId: 'test-phone-1' },
      ip: '10.50.0.4',
    });
    expect(reuse.status).toBe(400);
  });

  it('rejects an expired pairing code', async () => {
    const account = await signUp(t);
    const created = await call(t, 'POST', '/api/couriers', {
      cookie: account.cookie,
      body: { name: 'Clara Reis', phone: '21988887788', vehicle: 'bike' },
    });
    const { id } = created.json as unknown as { id: string };
    const pairing = await call(t, 'POST', `/api/couriers/${id}/pairing`, {
      cookie: account.cookie,
    });
    const { code } = pairing.json as unknown as { code: string };
    await t.db
      .prepare('update couriers set invite_expires_at = ? where id = ?')
      .bind(Date.now() - 1000, id)
      .run();
    const expired = await call(t, 'POST', '/api/courier/enroll', {
      body: { invite: code, consent: true, consentVersion: '1', deviceId: 'test-phone-1' },
      ip: '10.51.0.1',
    });
    expect(expired.status).toBe(400);
    expect((await call(t, 'GET', `/api/pair/${code}`)).status).toBe(404);
  });
});

describe('idempotent app mutations', () => {
  it('replays the same clientMutationId without duplicating positions or occurrences', async () => {
    const account = await signUp(t);
    const order = await newOrder(t, account);
    const courier = await newCourier(t, account, 'Elisa Rocha');
    await assign(t, account, order.id, courier.id);

    const mutationId = crypto.randomUUID();
    const point = {
      id: crypto.randomUUID(),
      lat: -22.9068,
      lng: -43.1729,
      at: Date.now(),
    };
    const first = await courierPost(
      courier.token,
      '/positions',
      { points: [point], clientMutationId: mutationId },
      { 'x-client-mutation-id': mutationId },
    );
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({ accepted: 0, ignored: 1 });
    const replay = await courierPost(
      courier.token,
      '/positions',
      { points: [point], clientMutationId: mutationId },
      { 'x-client-mutation-id': mutationId },
    );
    expect(replay.status).toBe(200);
    expect(replay.json).toEqual(first.json);
    const trackRow = await t.db
      .prepare('select count(*) as n from courier_track_points where point_id = ?')
      .bind(point.id)
      .first<{ n: number }>();
    expect(trackRow?.n).toBe(1);

    const issueId = crypto.randomUUID();
    const issue = await courierPost(courier.token, `/orders/${order.id}/issue`, {
      reason: 'damaged',
      note: 'Caixa amassada',
      clientMutationId: issueId,
    });
    expect(issue.status).toBe(200);
    const replayIssue = await courierPost(courier.token, `/orders/${order.id}/issue`, {
      reason: 'damaged',
      note: 'Caixa amassada',
      clientMutationId: issueId,
    });
    expect(replayIssue.json).toEqual(issue.json);
    const occurrences = await t.db
      .prepare('select count(*) as n from occurrences where order_id = ?')
      .bind(order.id)
      .first<{ n: number }>();
    expect(occurrences?.n).toBe(1);
  });
});
