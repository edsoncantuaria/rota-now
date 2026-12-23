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

interface Detail {
  order: {
    status: string;
    version: number;
    failureCode: string;
    courier: unknown;
    events: { type: string }[];
  };
}

describe('failed deliveries, rescheduling and the performance report', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.dispose());

  const detail = async (cookie: string, id: string) =>
    (await call(t, 'GET', `/api/orders/${id}`, { cookie })).json as unknown as Detail;

  it('records the reason, puts the load back in the queue and counts the failure', async () => {
    const account = await signUp(t);
    const courier = await newCourier(t, account);
    const order = await newOrder(t, account);
    await assign(t, account, order.id, courier.id);
    const failed = await call(t, 'POST', `/api/orders/${order.id}/transition`, {
      cookie: account.cookie,
      body: { to: 'failed', code: 'refused', reason: 'Parcel refused' },
    });
    expect(failed.status).toBe(200);
    const after = await detail(account.cookie, order.id);
    expect(after.order).toMatchObject({ status: 'failed', failureCode: 'refused' });

    const reschedule = (dueAt: number, expectedVersion = after.order.version) =>
      call(t, 'POST', `/api/orders/${order.id}/reschedule`, {
        cookie: account.cookie,
        body: { dueAt, expectedVersion },
      });
    expect((await reschedule(Date.now() - 1000)).json).toMatchObject({ error: 'past_due' });
    expect((await reschedule(Date.now() + 3_600_000, 1)).status).toBe(409);
    expect((await reschedule(Date.now() + 3_600_000)).status).toBe(200);

    const back = await detail(account.cookie, order.id);
    expect(back.order).toMatchObject({ status: 'pending', failureCode: '', courier: null });
    expect(back.order.events.map((e) => e.type)).toContain('rescheduled');
    expect((await reschedule(Date.now() + 3_600_000, back.order.version)).json).toMatchObject({
      error: 'invalid_state',
    });

    const report = await call(t, 'GET', '/api/reports/performance?period=today', {
      cookie: account.cookie,
    });
    expect(report.json).toMatchObject({
      totals: { delivered: 0, failed: 1, onTimePct: null },
      drivers: [{ courierId: courier.id, failed: 1 }],
    });
  });

  it('exports the same figures as CSV and keeps each company to itself', async () => {
    const account = await signUp(t);
    const courier = await newCourier(t, account, '=Formula Name');
    const order = await newOrder(t, account);
    await assign(t, account, order.id, courier.id);
    await call(t, 'POST', `/api/courier/orders/${order.id}/pickup`, { token: courier.token });
    const done = await call(t, 'POST', `/api/courier/orders/${order.id}/deliver`, {
      token: courier.token,
      body: { code: order.code, receivedBy: 'Portaria' },
    });
    expect(done.status).toBe(200);

    const csv = await call(t, 'GET', '/api/reports/performance.csv?period=7d', {
      cookie: account.cookie,
    });
    const [head, row, ...rest] = csv.text.trim().split(/\r?\n/);
    expect(head).toContain('driver,vehicle,delivered,failed,on_time,on_time_pct');
    expect(row).toContain("'=Formula Name");
    expect(row).toContain(',moto,1,0,1,100,');
    expect(rest).toHaveLength(0);

    const other = await signUp(t);
    const empty = await call(t, 'GET', '/api/reports/performance?period=30d', {
      cookie: other.cookie,
    });
    expect(empty.json).toMatchObject({ totals: { delivered: 0, failed: 0 }, drivers: [] });
    expect((await call(t, 'GET', '/api/reports/performance')).status).toBe(401);
  });
});
