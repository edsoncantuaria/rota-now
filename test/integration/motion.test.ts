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

const RIO = { lat: -22.9062, lng: -43.1784 };

interface CourierRow {
  id: string;
  gpsFlags: string[];
  position: { speedKmh: number | null; heading: number | null } | null;
}

describe('speed and heading reported by the driver app', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.dispose());

  const setup = async () => {
    const account = await signUp(t);
    const courier = await newCourier(t, account);
    const order = await newOrder(t, account);
    await assign(t, account, order.id, courier.id);
    return { account, courier };
  };
  const send = (token: string, extra: Record<string, unknown>) =>
    call(t, 'POST', '/api/courier/positions', {
      token,
      body: { points: [{ id: crypto.randomUUID(), ...RIO, at: Date.now(), ...extra }] },
    });
  const courierRow = async (cookie: string, id: string) => {
    const res = await call(t, 'GET', '/api/couriers', { cookie });
    const { couriers } = res.json as unknown as { couriers: CourierRow[] };
    return couriers.find((c) => c.id === id);
  };

  it('stores the reading and shows it to dispatch in km/h, live and on reload', async () => {
    const { account, courier } = await setup();
    t.events.length = 0;
    expect((await send(courier.token, { speedMps: 10, heading: 135 })).status).toBe(200);
    expect((await courierRow(account.cookie, courier.id))?.position).toMatchObject({
      speedKmh: 36,
      heading: 135,
    });
    expect(t.events.find((e) => e.event.type === 'position')?.event).toMatchObject({
      speedKmh: 36,
      heading: 135,
    });
  });

  it('keeps speed unknown when the device does not report it', async () => {
    const { account, courier } = await setup();
    await send(courier.token, {});
    expect((await courierRow(account.cookie, courier.id))?.position).toMatchObject({
      speedKmh: null,
      heading: null,
    });
  });

  it('rejects values outside the range', async () => {
    const { courier } = await setup();
    expect((await send(courier.token, { speedMps: -1 })).status).toBe(400);
    expect((await send(courier.token, { heading: 400 })).status).toBe(400);
  });

  it('flags an impossible reported speed and never displays it', async () => {
    const { account, courier } = await setup();
    await send(courier.token, { speedMps: 90, heading: 10 });
    const row = await courierRow(account.cookie, courier.id);
    expect(row?.gpsFlags).toContain('impossible_speed');
    expect(row?.position?.speedKmh).toBeNull();
  });
});
