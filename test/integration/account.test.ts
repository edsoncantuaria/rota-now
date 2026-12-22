import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDb } from '../../src/db/client';
import { DEFAULT_RETENTION_DAYS, purge, retentionDays } from '../../src/jobs/retention';
import {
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

const DAY = 86_400_000;

/** One delivered order with a recorded point. */
async function deliveredOrder() {
  const account = await signUp(t);
  const order = await newOrder(t, account, { customer: '=HYPERLINK("x")' });
  const courier = await newCourier(t, account);
  await assign(t, account, order.id, courier.id);
  const send = (path: string, body: unknown = {}) =>
    call(t, 'POST', `/api/courier${path}`, { token: courier.token, body });
  await send(`/orders/${order.id}/pickup`);
  await send('/positions', {
    points: [{ id: crypto.randomUUID(), lat: -22.9, lng: -43.22, at: Date.now() }],
  });
  await send(`/orders/${order.id}/deliver`, { code: order.code });
  return { account, order, courier };
}

const countPositions = async () =>
  (await t.db.prepare('select count(*) as n from positions').first<{ n: number }>())?.n;

describe('tenant isolation', () => {
  it('hides orders, couriers, history and export from another business', async () => {
    const { account, order, courier } = await deliveredOrder();
    const other = await signUp(t);
    const as = { cookie: other.cookie };
    expect((await call(t, 'GET', `/api/orders/${order.id}`, as)).status).toBe(404);
    expect((await call(t, 'POST', `/api/orders/${order.id}/cancel`, as)).status).toBe(404);
    expect((await call(t, 'DELETE', `/api/couriers/${courier.id}`, as)).status).toBe(404);
    const history = await call(t, 'GET', '/api/orders/history?period=all', as);
    expect(history.json).toEqual({ items: [] });
    const foreign = await newOrder(t, other);
    expect((await assign(t, other, foreign.id, courier.id)).status).toBe(409);
    const exported = await call(t, 'GET', '/api/account/export', as);
    expect(exported.text).not.toContain(account.email);
  });
});

describe('history and export', () => {
  it('exports CSV without letting a name become a spreadsheet formula', async () => {
    const { account } = await deliveredOrder();
    const csv = await call(t, 'GET', '/api/orders/history.csv?period=all', {
      cookie: account.cookie,
    });
    expect(csv.headers.get('content-type')).toContain('text/csv');
    expect(csv.text).toContain(`"'=HYPERLINK(""x"")"`);
  });

  it('exports the account without hashes', async () => {
    const { account } = await deliveredOrder();
    const res = await call(t, 'GET', '/api/account/export', { cookie: account.cookie });
    expect(res.status).toBe(200);
    expect(res.text).toContain(account.email);
    expect(res.text).not.toMatch(/Hash|pbkdf2/);
  });
});

describe('account removal and retention', () => {
  it('needs the password and then erases everything of that business only', async () => {
    const { account } = await deliveredOrder();
    const keep = await deliveredOrder();
    const remove = (password: string) =>
      call(t, 'POST', '/api/account/delete', { cookie: account.cookie, body: { password } });
    expect((await remove('wrong')).status).toBe(422);
    expect((await remove('a-good-password')).status).toBe(200);
    expect((await call(t, 'GET', '/api/orders', { cookie: account.cookie })).status).toBe(401);
    const row = await t.db
      .prepare('select count(*) as n from users where email = ?')
      .bind(account.email)
      .first<{ n: number }>();
    expect(row?.n).toBe(0);
    const still = await call(t, 'GET', `/api/orders/${keep.order.id}`, {
      cookie: keep.account.cookie,
    });
    expect(still.status).toBe(200);
  });

  it('drops routes older than the retention period and keeps recent ones', async () => {
    await deliveredOrder();
    const before = await countPositions();
    await purge(getDb(t.env.DB), 90, Date.now());
    expect(await countPositions()).toBe(before);
    await purge(getDb(t.env.DB), 90, Date.now() + 91 * DAY);
    expect(await countPositions()).toBe(0);
    const pins = await t.db
      .prepare('select count(*) as n from couriers where last_lat is not null')
      .first<{ n: number }>();
    expect(pins?.n).toBe(0);
    expect(retentionDays('30')).toBe(30);
    expect(retentionDays('-1')).toBe(DEFAULT_RETENTION_DAYS);
    expect(retentionDays(undefined)).toBe(DEFAULT_RETENTION_DAYS);
  });
});
