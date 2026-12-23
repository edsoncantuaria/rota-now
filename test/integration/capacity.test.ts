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

interface Cargo {
  weightKg: number;
  volumeM3: number;
}

interface Driver {
  id: string;
  capacityKg: number | null;
  capacityM3: number | null;
  cargo: Cargo;
}

describe('vehicle capacity', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.dispose());

  const drivers = async (account: Account) =>
    (
      (await call(t, 'GET', '/api/couriers', { cookie: account.cookie })).json as unknown as {
        couriers: Driver[];
      }
    ).couriers;
  const excessFor = async (account: Account, orderId: string) =>
    (
      (await call(t, 'GET', `/api/orders/${orderId}/candidates`, { cookie: account.cookie }))
        .json as unknown as { candidates: { excess: Cargo | null }[] }
    ).candidates[0]!.excess;
  const limit = (account: Account, id: string, body: unknown) =>
    call(t, 'PATCH', `/api/couriers/${id}`, { cookie: account.cookie, body });

  it('warns past a declared limit and never blocks the assignment', async () => {
    const account = await signUp(t);
    const courier = await newCourier(t, account);
    const first = await newOrder(t, account, { weightKg: 12.5, volumeM3: 0.2 });
    const second = await newOrder(t, account, { weightKg: 10 });

    // Nothing declared on the vehicle: no limit.
    await assign(t, account, first.id, courier.id);
    expect(await excessFor(account, second.id)).toBeNull();

    expect((await limit(account, courier.id, { capacityKg: 20, capacityM3: null })).status).toBe(
      200,
    );
    expect(await excessFor(account, second.id)).toEqual({ weightKg: 2.5, volumeM3: 0 });
    // A load already on board is not counted twice.
    expect(await excessFor(account, first.id)).toBeNull();

    expect((await assign(t, account, second.id, courier.id)).status).toBe(200);
    const [driver] = await drivers(account);
    expect(driver).toMatchObject({ capacityKg: 20, cargo: { weightKg: 22.5, volumeM3: 0.2 } });
  });

  it('keeps everything optional and refuses figures that make no sense', async () => {
    const account = await signUp(t);
    const courier = await newCourier(t, account);
    const order = await newOrder(t, account);
    await assign(t, account, order.id, courier.id);
    const [driver] = await drivers(account);
    expect(driver).toMatchObject({
      capacityKg: null,
      capacityM3: null,
      cargo: { weightKg: 0, volumeM3: 0 },
    });
    expect((await limit(account, courier.id, { capacityKg: 0, capacityM3: null })).status).toBe(
      400,
    );
    expect((await limit(account, courier.id, { capacityKg: -1, capacityM3: null })).status).toBe(
      400,
    );
    const other = await signUp(t);
    expect((await limit(other, courier.id, { capacityKg: 1, capacityM3: 1 })).status).toBe(404);
  });

  it('reads weight and volume from a spreadsheet, keeping unreadable text in the note', async () => {
    const account = await signUp(t);
    const row = {
      customer: 'Ana Prado',
      phone: '21988887777',
      address: 'R. do Mercado, 10',
      region: 'centro',
      store: 'CD Centro',
    };
    const res = await call(t, 'POST', '/api/orders/import', {
      cookie: account.cookie,
      body: {
        format: 'json',
        data: [
          { ...row, peso: '3,5', volume: '0,04' },
          { ...row, peso: 'leve' },
        ],
      },
    });
    expect(res.status, res.text).toBeLessThan(300);
    const { orders } = (await call(t, 'GET', '/api/orders', { cookie: account.cookie }))
      .json as unknown as {
      orders: { weightKg: number | null; volumeM3: number | null; note: string }[];
    };
    expect(orders).toHaveLength(2);
    expect(orders.find((o) => o.weightKg === 3.5)).toMatchObject({ volumeM3: 0.04, note: '' });
    expect(orders.find((o) => o.weightKg === null)!.note).toContain('leve');
  });
});
