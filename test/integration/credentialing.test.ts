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

beforeAll(async () => {
  t = await createTestApp({ AUTH_LIMITS_MAX: '1000' });
});
afterAll(async () => {
  await t.dispose();
});

interface Activation {
  token: string;
  state: string;
  business: string;
  courierId: string;
}

let ips = 0;
const enroll = (invite: string, deviceId: string, ip = `10.60.0.${(ips += 1)}`) =>
  call(t, 'POST', '/api/courier/enroll', {
    body: { invite, consent: true, consentVersion: '1', deviceId, deviceName: 'Moto G' },
    ip,
  });

const me = (token: string, device: string) => call(t, 'GET', '/api/courier/me', { token, device });

async function invite(account: Account, name = 'Lia Campos') {
  const created = await call(t, 'POST', '/api/couriers', {
    cookie: account.cookie,
    body: { name, phone: '21977776666', vehicle: 'van' },
  });
  return created.json as unknown as { id: string; invite: string };
}

const change = (account: Account, id: string, action: string) =>
  call(t, 'POST', `/api/couriers/${id}/${action}`, { cookie: account.cookie });

async function pairingCode(account: Account, id: string): Promise<string> {
  const res = await call(t, 'POST', `/api/couriers/${id}/pairing`, { cookie: account.cookie });
  return (res.json as unknown as { code: string }).code;
}

const errorOf = (res: { json: unknown }) => (res.json as { error: string }).error;

describe('courier credentialing', () => {
  it('gives nothing to an app without a company credential', async () => {
    for (const path of ['me', 'route', 'messages', 'risk/zones', 'geocode', 'live']) {
      expect((await call(t, 'GET', `/api/courier/${path}`)).status, path).toBe(401);
      const forged = await call(t, 'GET', `/api/courier/${path}`, {
        token: 'made-up',
        device: 'phone-000',
      });
      expect(forged.status, path).toBe(401);
    }
    const positions = await call(t, 'POST', '/api/courier/positions', { body: { points: [] } });
    expect(positions.status).toBe(401);
  });

  it('uses each code once and tells used, expired and unknown codes apart', async () => {
    const account = await signUp(t);
    const courier = await invite(account);
    const first = await enroll(courier.invite, 'phone-aaaa');
    expect(first.status).toBe(201);
    expect(first.json).toMatchObject({ state: 'active', courierId: courier.id });
    expect(errorOf(await enroll(courier.invite, 'phone-bbbb'))).toBe('used_invite');
    expect(errorOf(await call(t, 'GET', `/api/pair/${courier.invite}`))).toBe('used_pairing');
    expect(errorOf(await enroll('ZZZZZZZZ', 'phone-bbbb'))).toBe('invalid_invite');

    const late = await invite(account, 'Noa Braga');
    await t.db
      .prepare('update couriers set invite_expires_at = ? where id = ?')
      .bind(Date.now() - 1000, late.id)
      .run();
    expect(errorOf(await enroll(late.invite, 'phone-cccc'))).toBe('expired_invite');
    expect(errorOf(await call(t, 'GET', `/api/pair/${late.invite}`))).toBe('expired_pairing');

    const stored = await t.db
      .prepare('select code_hash from courier_audit where code_hash is not null')
      .all<{ code_hash: string }>();
    expect(stored.results.map((r) => r.code_hash)).not.toContain(courier.invite);
  });

  it('limits code lookups per address', async () => {
    const strict = await createTestApp();
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 11; i += 1)
        statuses.push((await call(strict, 'GET', '/api/pair/ZZZZZZZZ', { ip: '10.9.9.9' })).status);
      expect(statuses.at(-1)).toBe(429);
    } finally {
      await strict.dispose();
    }
  });

  it('binds the token to the phone and holds a new phone for approval', async () => {
    const account = await signUp(t);
    const courier = await invite(account);
    const { token } = (await enroll(courier.invite, 'phone-old1')).json as unknown as Activation;
    expect((await me(token, 'phone-old1')).status).toBe(200);
    expect(errorOf(await me(token, 'phone-thief'))).toBe('device_mismatch');
    expect(errorOf(await me(token, ''))).toBe('device_mismatch');

    const next = (await enroll(await pairingCode(account, courier.id), 'phone-new2'))
      .json as unknown as Activation;
    expect(next.state).toBe('pending');
    expect((await me(token, 'phone-old1')).status).toBe(401);
    const waiting = await me(next.token, 'phone-new2');
    expect([waiting.status, errorOf(waiting)]).toEqual([403, 'pending_approval']);

    expect((await change(account, courier.id, 'approve')).status).toBe(200);
    expect((await me(next.token, 'phone-new2')).status).toBe(200);
    expect((await change(account, courier.id, 'approve')).status).toBe(409);
  });

  it('suspends, reactivates and revokes on the very next call and records who did it', async () => {
    const account = await signUp(t);
    const order = await newOrder(t, account);
    const courier = await newCourier(t, account);
    await assign(t, account, order.id, courier.id);
    await call(t, 'POST', `/api/courier/orders/${order.id}/en-route-pickup`, {
      token: courier.token,
    });

    expect((await change(account, courier.id, 'suspend')).status).toBe(200);
    expect(errorOf(await me(courier.token, courier.device))).toBe('suspended');
    const blocked = await call(t, 'POST', `/api/couriers/${courier.id}/pairing`, {
      cookie: account.cookie,
    });
    expect(blocked.status).toBe(409);

    await change(account, courier.id, 'reactivate');
    expect((await me(courier.token, courier.device)).status).toBe(200);

    t.events.length = 0;
    expect((await change(account, courier.id, 'revoke')).json).toMatchObject({
      state: 'revoked',
      released: 1,
    });
    const gone = await me(courier.token, courier.device);
    expect([gone.status, errorOf(gone)]).toEqual([401, 'revoked']);
    expect(t.events.map((e) => e.event)).toContainEqual(
      expect.objectContaining({ type: 'credential', state: 'revoked' }),
    );
    const queue = await call(t, 'GET', `/api/orders/${order.id}`, { cookie: account.cookie });
    expect(queue.json).toMatchObject({ order: { status: 'pending' } });

    const history = await call(t, 'GET', `/api/couriers/${courier.id}/history`, {
      cookie: account.cookie,
    });
    const rows = (history.json as unknown as { history: { action: string; actorName: string }[] })
      .history;
    expect(rows.map((r) => r.action).sort()).toEqual(
      ['activated', 'created', 'reactivated', 'revoked', 'suspended'].sort(),
    );
    expect(rows.find((r) => r.action === 'revoked')?.actorName).toBe('Owner');
    expect(rows.find((r) => r.action === 'activated')?.actorName).toBe('');
  });

  it('keeps two companies of one driver apart and revoking one keeps the other', async () => {
    const [north, south] = [await signUp(t), await signUp(t)];
    const inNorth = await invite(north, 'Ravi Luz');
    const inSouth = await invite(south, 'Ravi Luz');
    const a = (await enroll(inNorth.invite, 'phone-ravi')).json as unknown as Activation;
    const b = (await enroll(inSouth.invite, 'phone-ravi')).json as unknown as Activation;
    expect(a.business).not.toBe(b.business);
    const orderNorth = await newOrder(t, north, { customer: 'North Customer' });
    await assign(t, north, orderNorth.id, a.courierId);

    expect((await me(a.token, 'phone-ravi')).text).toContain('North Customer');
    expect((await me(b.token, 'phone-ravi')).text).not.toContain('North Customer');
    const foreign = await call(t, 'GET', `/api/courier/orders/${orderNorth.id}/messages`, {
      token: b.token,
      device: 'phone-ravi',
    });
    expect(foreign.status).toBe(404);

    await call(t, 'POST', '/api/courier/positions', {
      token: a.token,
      device: 'phone-ravi',
      body: { points: [{ id: crypto.randomUUID(), lat: -22.91, lng: -43.17, at: Date.now() }] },
    });
    const southBoard = await call(t, 'GET', '/api/couriers/access', { cookie: south.cookie });
    expect(southBoard.text).not.toContain(a.courierId);
    const southCouriers = await call(t, 'GET', '/api/couriers', { cookie: south.cookie });
    expect(southCouriers.json).toMatchObject({ couriers: [{ id: b.courierId, position: null }] });
    for (const action of ['approve', 'suspend', 'revoke'])
      expect((await change(south, a.courierId, action)).status, action).toBe(404);
    const history = await call(t, 'GET', `/api/couriers/${a.courierId}/history`, {
      cookie: south.cookie,
    });
    expect(history.status).toBe(404);

    await change(north, a.courierId, 'revoke');
    expect((await me(a.token, 'phone-ravi')).status).toBe(401);
    expect((await me(b.token, 'phone-ravi')).status).toBe(200);
  });
});
