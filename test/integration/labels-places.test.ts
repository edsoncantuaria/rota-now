import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDb } from '../../src/db/client';
import { baseline } from '../../src/risk/baseline';
import { zonesIn } from '../../src/risk/store';
import { labelCode, buildLabel, toZpl } from '../../src/services/zpl';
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
let a: Account;
let b: Account;
const json = <T>(res: { json: unknown }) => res.json as T;

beforeAll(async () => {
  t = await createTestApp({ OSRM_BASE_URL: 'http://127.0.0.1:1' });
  a = await signUp(t);
  b = await signUp(t);
});
afterAll(() => t.dispose());

describe('Zebra labels', () => {
  const data = {
    number: 2041,
    orderId: '9f3a1c7b-0000-4000-8000-000000000000',
    customer: 'Ana ^XA~JA Prado\\',
    address: 'R. do Mercado, 10 '.repeat(20),
    pickup: 'CD Centro',
    note: '',
    dueAt: Date.parse('2026-12-23T16:00:00Z'),
  };

  it('derives a stable code from the order and prints it in Code 128 and QR', () => {
    expect(labelCode({ number: 2041, id: data.orderId })).toBe('RN1-2041-9F3A1C7B');
    for (const size of ['100x150', '100x50'] as const) {
      const label = buildLabel(data, size);
      const zpl = toZpl(label);
      expect(zpl.startsWith('^XA\n^CI28\n^PW799')).toBe(true);
      expect(zpl).toContain(size === '100x150' ? '^LL1199' : '^LL400');
      expect(zpl).toContain('^FD>:RN1-2041-9F3A1C7B^FS');
      expect(zpl).toContain('^FDQA,RN1-2041-9F3A1C7B^FS');
      expect(label.elements.every((e) => e.x >= 0 && e.x < 799 && e.y < label.height)).toBe(true);
    }
  });

  it('strips ZPL control characters typed into the data', () => {
    const zpl = toZpl(buildLabel(data, '100x150'));
    expect(zpl.match(/\^XA/g)).toHaveLength(1);
    expect(zpl).not.toContain('~JA');
    expect(zpl).not.toContain('\\');
  });

  it('serves one label, a batch and a driver manifest, only to the owner', async () => {
    const first = await newOrder(t, a);
    const second = await newOrder(t, a, { customer: 'Bia Souza' });
    const courier = await newCourier(t, a);
    await assign(t, a, first.id, courier.id);

    const file = await call(t, 'GET', `/api/orders/${first.id}/label.zpl?size=100x50&lang=pt-BR`, {
      cookie: a.cookie,
    });
    expect(file.status).toBe(200);
    expect(file.headers.get('content-disposition')).toContain('.zpl');
    expect(file.text).toContain('PRAZO');

    const batch = await call(t, 'POST', '/api/labels/batch.zpl', {
      cookie: a.cookie,
      body: { orderIds: [first.id, second.id] },
    });
    expect(batch.text.match(/\^XZ/g)).toHaveLength(2);

    const manifest = await call(t, 'POST', '/api/labels/batch', {
      cookie: a.cookie,
      body: { courierId: courier.id },
    });
    expect(json<{ labels: { orderId: string }[] }>(manifest).labels).toMatchObject([
      { orderId: first.id },
    ]);

    const home = await call(t, 'GET', '/api/courier/me', { token: courier.token });
    const [load] = json<{ orders: { labelCode: string }[] }>(home).orders;
    expect(batch.text).toContain(load!.labelCode);

    expect(
      (await call(t, 'GET', `/api/orders/${first.id}/label.zpl`, { cookie: b.cookie })).status,
    ).toBe(404);
    const foreign = await call(t, 'POST', '/api/labels/batch.zpl', {
      cookie: b.cookie,
      body: { orderIds: [first.id] },
    });
    expect(foreign.status).toBe(404);
  });
});

describe('registered and one-off places', () => {
  interface Place {
    id: string;
    kind: string;
    origin: string;
    name: string;
  }
  const places = async (account: Account) =>
    json<{ stores: Place[] }>(await call(t, 'GET', '/api/stores', { cookie: account.cookie }))
      .stores;

  it('registers a depot and removes it while unused', async () => {
    const created = await call(t, 'POST', '/api/stores', {
      cookie: a.cookie,
      body: { name: 'North depot', kind: 'depot', lat: -22.87, lng: -43.27 },
    });
    const { id } = json<{ store: Place }>(created).store;
    expect((await places(a)).find((p) => p.id === id)).toMatchObject({
      kind: 'depot',
      origin: 'user',
    });
    const remove = (account: Account) =>
      call(t, 'DELETE', `/api/stores/${id}`, { cookie: account.cookie });
    expect((await remove(b)).status).toBe(404);
    expect((await remove(a)).status).toBe(200);
  });

  it('takes a one-off pickup address without listing it as a place', async () => {
    const before = (await places(a)).length;
    const res = await call(t, 'POST', '/api/orders', {
      cookie: a.cookie,
      body: {
        customer: 'Carla Nunes',
        customerPhone: '21988887777',
        address: 'R. do Catete, 310',
        region: 'largo',
        pickup: {
          name: 'Supplier Lima',
          address: 'R. Bela, 40, São Cristóvão',
          lat: -22.89,
          lng: -43.22,
        },
      },
    });
    expect(res.status, res.text).toBe(201);
    expect(json<{ order: { store: object } }>(res).order.store).toMatchObject({
      name: 'Supplier Lima',
      lat: -22.89,
    });
    expect(await places(a)).toHaveLength(before);
    const board = await call(t, 'GET', '/api/orders', { cookie: a.cookie });
    expect(json<{ stores: { name: string }[] }>(board).stores.map((s) => s.name)).not.toContain(
      'Supplier Lima',
    );
  });

  it('wants exactly one kind of pickup and keeps used places', async () => {
    const both = await call(t, 'POST', '/api/orders', {
      cookie: a.cookie,
      body: {
        customer: 'Carla Nunes',
        customerPhone: '21988887777',
        address: 'R. do Catete, 310',
        region: 'largo',
      },
    });
    expect(both.status).toBe(400);
    await newOrder(t, a);
    const used = await call(t, 'DELETE', `/api/stores/${a.storeId}`, { cookie: a.cookie });
    expect(used.status).toBe(409);
  });
});

describe('bundled public data', () => {
  it('loads the real snapshot once and records where it came from', async () => {
    const res = await call(t, 'GET', '/api/risk/zones?bbox=-43.3,-23,-43.14,-22.85', {
      cookie: a.cookie,
    });
    expect(res.status, res.text).toBe(200);
    const zones = json<{ zones: { source: string }[] }>(res).zones;
    expect(zones.some((z) => z.source === 'isp')).toBe(true);
    expect(zones.some((z) => z.source === 'datario')).toBe(true);
    const all = await zonesIn(getDb(t.env.DB), t.env.DB, null, null, Date.now());
    expect(all).toHaveLength(baseline.districts.length + baseline.favelas.length);
    const providers = await call(t, 'GET', '/api/risk/providers', { cookie: a.cookie });
    expect(
      json<{ providers: { id: string; enabled: boolean }[] }>(providers).providers.find(
        (p) => p.id === 'fogocruzado',
      )?.enabled,
    ).toBe(false);
  });
});
