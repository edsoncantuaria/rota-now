import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assign,
  call,
  createTestApp,
  newCourier,
  newOrder,
  signUp,
  type Account,
  type TestApp,
} from '../helpers/app';

let t: TestApp;
let account: Account;
beforeAll(async () => {
  t = await createTestApp();
  account = await signUp(t);
});
afterAll(() => t.dispose());

interface Detail {
  order: {
    status: string;
    storedStatus: string;
    trail: unknown[];
    events: { type: string }[];
    courier: { id: string } | null;
    distanceM: number | null;
    receivedBy: string;
  };
}
const detail = async (id: string) =>
  (await call(t, 'GET', `/api/orders/${id}`, { cookie: account.cookie })).json as unknown as Detail;

const courierPost = (token: string, path: string, body: unknown = {}) =>
  call(t, 'POST', `/api/courier${path}`, { token, body });

const point = (at = Date.now(), id: string = crypto.randomUUID()) => ({
  id,
  lat: -22.9,
  lng: -43.22,
  at,
});

describe('order lifecycle', () => {
  it('goes from creation to a code-confirmed receipt, tracking only after pickup', async () => {
    const order = await newOrder(t, account);
    const courier = await newCourier(t, account);
    expect((await assign(t, account, order.id, courier.id)).status).toBe(200);

    const early = await courierPost(courier.token, '/positions', { points: [point()] });
    expect(early.json).toMatchObject({ accepted: 0, ignored: 1 });

    expect((await courierPost(courier.token, `/orders/${order.id}/pickup`)).status).toBe(200);
    const fix = point();
    const first = await courierPost(courier.token, '/positions', { points: [fix], battery: 80 });
    expect(first.json).toMatchObject({ accepted: 1, duplicates: 0 });
    // The offline queue may send the same batch twice.
    const again = await courierPost(courier.token, '/positions', { points: [fix] });
    expect(again.json).toMatchObject({ accepted: 0, duplicates: 1 });
    expect(t.events.some((e) => e.event.type === 'position')).toBe(true);

    const wrong = order.code === '0000' ? '1111' : '0000';
    const refused = await courierPost(courier.token, `/orders/${order.id}/deliver`, {
      code: wrong,
    });
    expect(refused.status).toBe(422);
    expect(refused.json).toMatchObject({ attemptsLeft: 2 });
    const done = await courierPost(courier.token, `/orders/${order.id}/deliver`, {
      code: order.code,
      receivedBy: 'Porter',
    });
    expect(done.status).toBe(200);

    const { order: receipt } = await detail(order.id);
    expect(receipt).toMatchObject({ storedStatus: 'delivered', receivedBy: 'Porter' });
    expect(receipt.trail).toHaveLength(1);
    expect(receipt.distanceM).toBeGreaterThan(0);
    expect(receipt.events.map((e) => e.type)).toEqual([
      'created',
      'assigned',
      'picked_up',
      'delivered',
    ]);
  });

  it('locks the order after three wrong codes', async () => {
    const order = await newOrder(t, account);
    const courier = await newCourier(t, account, 'Marta Quintela');
    await assign(t, account, order.id, courier.id);
    await courierPost(courier.token, `/orders/${order.id}/pickup`);
    const wrong = order.code === '0000' ? '1111' : '0000';
    const path = `/orders/${order.id}/deliver`;
    await courierPost(courier.token, path, { code: wrong });
    await courierPost(courier.token, path, { code: wrong });
    expect((await courierPost(courier.token, path, { code: wrong })).status).toBe(423);
    expect((await courierPost(courier.token, path, { code: order.code })).status).toBe(423);
  });

  it('does not let two dispatchers overwrite each other', async () => {
    const order = await newOrder(t, account);
    const first = await newCourier(t, account, 'Iara Monteclaro');
    const second = await newCourier(t, account, 'Tiago Bellini');
    expect((await assign(t, account, order.id, first.id)).status).toBe(200);
    const stale = await assign(t, account, order.id, second.id, null);
    expect(stale.status).toBe(409);
    expect(stale.json).toMatchObject({ error: 'conflict' });
    expect((await assign(t, account, order.id, second.id, first.id)).status).toBe(200);
  });

  it('refuses a paused courier and a fourth order on the same one', async () => {
    const courier = await newCourier(t, account, 'Rui Camargo');
    for (let i = 0; i < 3; i += 1) {
      const order = await newOrder(t, account);
      expect((await assign(t, account, order.id, courier.id)).status).toBe(200);
    }
    const fourth = await newOrder(t, account);
    expect((await assign(t, account, fourth.id, courier.id)).json).toMatchObject({
      error: 'courier_busy',
    });
    const paused = await newCourier(t, account, 'Nair Ribeiro');
    await courierPost(paused.token, '/sharing', { sharing: false });
    expect((await assign(t, account, fourth.id, paused.id)).json).toMatchObject({
      error: 'courier_unavailable',
    });
    expect((await courierPost(paused.token, '/positions', { points: [point()] })).status).toBe(409);
  });

  it('removing a courier revokes the device and returns open orders to the queue', async () => {
    const order = await newOrder(t, account);
    const courier = await newCourier(t, account, 'Ivo Camargo');
    await assign(t, account, order.id, courier.id);
    await call(t, 'DELETE', `/api/couriers/${courier.id}`, { cookie: account.cookie });
    expect((await call(t, 'GET', '/api/courier/me', { token: courier.token })).status).toBe(401);
    expect((await detail(order.id)).order).toMatchObject({ status: 'pending', courier: null });
  });

  it('cancels once and rejects invalid input', async () => {
    const order = await newOrder(t, account);
    const cancel = () =>
      call(t, 'POST', `/api/orders/${order.id}/cancel`, { cookie: account.cookie });
    expect((await cancel()).status).toBe(200);
    expect((await cancel()).status).toBe(409);
    const bad = await call(t, 'POST', '/api/orders', {
      cookie: account.cookie,
      body: { customer: 'A', customerPhone: '123', address: 'x', region: 'mars', storeId: 'no' },
    });
    expect(bad.status).toBe(400);
  });

  it('burns the invite after the first use', async () => {
    const courier = await newCourier(t, account, 'Rita Bastos');
    const reuse = await call(t, 'POST', '/api/courier/enroll', {
      body: {
        invite: courier.invite,
        consent: true,
        consentVersion: '1',
        deviceId: 'test-phone-1',
      },
      ip: '10.7.0.1',
    });
    expect(reuse.status).toBe(400);
    const noConsent = await call(t, 'POST', '/api/courier/enroll', {
      body: {
        invite: courier.invite,
        consent: false,
        consentVersion: '1',
        deviceId: 'test-phone-1',
      },
    });
    expect(noConsent.status).toBe(400);
  });
});
