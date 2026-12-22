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

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.dispose());

const login = async (email: string) => {
  const res = await call(t, 'POST', '/api/auth/login', {
    body: { email, password: 'a-good-password' },
    ip: `10.${Math.floor(Math.random() * 200)}.0.${Math.floor(Math.random() * 200)}`,
  });
  expect(res.status).toBe(200);
  return res.cookie;
};

describe('organization roles', () => {
  it('lets viewers read only and restricts team administration to admins', async () => {
    const admin = await signUp(t);
    const team = await call(t, 'POST', '/api/team', {
      cookie: admin.cookie,
      body: {
        name: 'Vera Viewer',
        email: 'viewer-role@example.com',
        password: 'a-good-password',
        role: 'viewer',
      },
    });
    expect(team.status).toBe(201);
    const member = await call(t, 'POST', '/api/team', {
      cookie: admin.cookie,
      body: {
        name: 'Duda Dispatcher',
        email: 'dispatcher-role@example.com',
        password: 'a-good-password',
        role: 'dispatcher',
      },
    });
    expect(member.status).toBe(201);
    const memberId = (member.json as { member: { id: string } }).member.id;

    const viewer = await login('viewer-role@example.com');
    expect((await call(t, 'GET', '/api/orders', { cookie: viewer })).status).toBe(200);
    expect((await call(t, 'GET', '/api/alerts', { cookie: viewer })).status).toBe(200);
    const denied = await call(t, 'POST', '/api/orders', {
      cookie: viewer,
      body: {
        customer: 'Sem Permissão',
        customerPhone: '21988887777',
        address: 'R. do Ouvidor, 10',
        region: 'centro',
        storeId: admin.storeId,
      },
    });
    expect(denied.status).toBe(403);
    expect(denied.json).toMatchObject({ error: 'forbidden' });

    const dispatcher = await login('dispatcher-role@example.com');
    expect(
      (
        await call(t, 'POST', '/api/orders', {
          cookie: dispatcher,
          body: {
            customer: 'Pode Criar',
            customerPhone: '21988887777',
            address: 'R. do Ouvidor, 11',
            region: 'centro',
            storeId: admin.storeId,
          },
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await call(t, 'POST', '/api/team', {
          cookie: dispatcher,
          body: {
            name: 'Nao Pode',
            email: 'nope-role@example.com',
            password: 'a-good-password',
            role: 'viewer',
          },
        })
      ).status,
    ).toBe(403);

    const changed = await call(t, 'PATCH', `/api/team/${memberId}`, {
      cookie: admin.cookie,
      body: { role: 'viewer' },
    });
    expect(changed.status).toBe(200);
    const list = await call(t, 'GET', '/api/team', { cookie: admin.cookie });
    expect(
      (list.json as { members: { id: string; role: string }[] }).members.find(
        (m) => m.id === memberId,
      )?.role,
    ).toBe('viewer');
    expect(
      (await call(t, 'DELETE', `/api/team/${memberId}`, { cookie: admin.cookie })).status,
    ).toBe(200);
  });
});

describe('stores, delivery windows and settings', () => {
  it('manages stores/windows and applies the configured geofence radius', async () => {
    const account = await signUp(t);
    const stores = await call(t, 'GET', '/api/stores', { cookie: account.cookie });
    const initial = (stores.json as { stores: { id: string; windows: unknown[] }[] }).stores;
    // Only the places this business registered itself: nothing is created for it.
    expect(initial.length).toBe(2);
    expect(initial[0]?.windows).toEqual([]);

    const created = await call(t, 'POST', '/api/stores', {
      cookie: account.cookie,
      body: {
        name: 'Depósito Lapa',
        address: 'R. do Lavradio, 500, Lapa',
        lat: -22.9134,
        lng: -43.1805,
      },
    });
    expect(created.status).toBe(201);
    const storeId = (created.json as { store: { id: string } }).store.id;
    const window = await call(t, 'POST', `/api/stores/${storeId}/windows`, {
      cookie: account.cookie,
      body: { weekday: 1, startMinute: 540, endMinute: 1020 },
    });
    expect(window.status).toBe(201);
    const windowId = (window.json as { id: string }).id;
    const badWindow = await call(t, 'POST', `/api/stores/${storeId}/windows`, {
      cookie: account.cookie,
      body: { weekday: 1, startMinute: 1200, endMinute: 600 },
    });
    expect(badWindow.status).toBe(400);
    const listed = await call(t, 'GET', '/api/stores', { cookie: account.cookie });
    const store = (
      listed.json as { stores: { id: string; windows: { id: string }[] }[] }
    ).stores.find((s) => s.id === storeId);
    expect(store?.windows.map((w) => w.id)).toEqual([windowId]);
    expect(
      (
        await call(t, 'DELETE', `/api/stores/${storeId}/windows/${windowId}`, {
          cookie: account.cookie,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call(t, 'PATCH', `/api/stores/${storeId}`, {
          cookie: account.cookie,
          body: { active: false },
        })
      ).status,
    ).toBe(200);

    const settings = await call(t, 'GET', '/api/settings', { cookie: account.cookie });
    expect(settings.json).toMatchObject({ settings: { geofenceRadiusM: 80 } });
    expect(
      (
        await call(t, 'PATCH', '/api/settings', {
          cookie: account.cookie,
          body: { geofenceRadiusM: 140 },
        })
      ).status,
    ).toBe(200);

    const map = (await call(t, 'GET', '/api/orders', { cookie: account.cookie })).json as {
      stores: { id: string; lat: number; lng: number }[];
    };
    const firstStore = map.stores[0];
    if (!firstStore) throw new Error('no store');
    const order = await newOrder(t, account, { storeId: firstStore.id });
    const courier = await newCourier(t, account, 'Rita Alencar');
    await assign(t, account, order.id, courier.id);
    const offsetLat = firstStore.lat + 100 / 111_320;
    await call(t, 'POST', '/api/courier/positions', {
      token: courier.token,
      body: {
        points: [{ id: crypto.randomUUID(), lat: offsetLat, lng: firstStore.lng, at: Date.now() }],
      },
    });
    const detail = await call(t, 'GET', `/api/orders/${order.id}`, { cookie: account.cookie });
    expect(
      (detail.json as { order: { events: { type: string }[] } }).order.events.some(
        (e) => e.type === 'arrived_pickup',
      ),
    ).toBe(true);
  });
});

describe('order import and export', () => {
  it('validates CSV row by row, supports dry-run and exports JSON/CSV', async () => {
    const account = await signUp(t);
    const csv = [
      'customer,customer_phone,address,region,store_id,note,dest_lat,dest_lng,due_at',
      `Camila Duarte,21988887777,"R. do Ouvidor, 20",centro,${account.storeId},"portaria, lado B",-22.905,-43.175,${Date.now() + 30 * 60_000}`,
      `Linha Ruim,123,Endereco curto,mars,${account.storeId},,,-22.9,-43.1,`,
    ].join('\n');
    const dry = await call(t, 'POST', '/api/orders/import', {
      cookie: account.cookie,
      body: { format: 'csv', data: csv, dryRun: true },
    });
    expect(dry.status).toBe(200);
    const dryReport = dry.json as {
      total: number;
      imported: number;
      errors: { row: number; field?: string; error: string }[];
      dryRun: boolean;
    };
    expect(dryReport).toMatchObject({ total: 2, imported: 1, dryRun: true });
    expect(dryReport.errors.some((e) => e.row === 3)).toBe(true);
    const before = await call(t, 'GET', '/api/orders', { cookie: account.cookie });
    expect((before.json as { orders: unknown[] }).orders).toHaveLength(0);

    const real = await call(t, 'POST', '/api/orders/import', {
      cookie: account.cookie,
      body: { format: 'csv', data: csv },
    });
    expect(real.status).toBe(200);
    expect(real.json).toMatchObject({ imported: 1, total: 2 });
    const after = await call(t, 'GET', '/api/orders', { cookie: account.cookie });
    const orders = (after.json as { orders: { customer: string; address: string; note: string }[] })
      .orders;
    expect(orders[0]).toMatchObject({
      customer: 'Camila Duarte',
      address: 'R. do Ouvidor, 20',
      note: 'portaria, lado B',
    });

    const jsonImport = await call(t, 'POST', '/api/orders/import', {
      cookie: account.cookie,
      body: {
        format: 'json',
        data: [
          {
            customer: 'Json Valido',
            customerPhone: '21977776666',
            address: 'R. da Carioca, 50',
            region: 'centro',
            store: 'CD Centro',
          },
          {
            customer: 'Json Sem Loja',
            customerPhone: '21977776666',
            address: 'R. da Carioca, 60',
            region: 'centro',
            storeId: crypto.randomUUID(),
          },
        ],
      },
    });
    expect(jsonImport.json).toMatchObject({ total: 2, imported: 1 });
    expect(
      (jsonImport.json as { errors: { row: number; error: string }[] }).errors.some(
        (e) => e.row === 2 && e.error === 'store_not_found',
      ),
    ).toBe(true);

    const exportedJson = await call(t, 'GET', '/api/orders/export?format=json', {
      cookie: account.cookie,
    });
    expect(exportedJson.status).toBe(200);
    const exported = exportedJson.json as { orders: { customer: string }[] };
    expect(exported.orders.map((o) => o.customer)).toContain('Camila Duarte');
    expect(exportedJson.text).not.toContain('codeHash');
    const exportedCsv = await call(t, 'GET', '/api/orders/export?format=csv', {
      cookie: account.cookie,
    });
    expect(exportedCsv.status).toBe(200);
    expect(exportedCsv.headers.get('content-type')).toContain('text/csv');
    expect(exportedCsv.text).toContain('Camila Duarte');
    expect(exportedCsv.text.split('\n')[0]).toContain('customer_phone');
  });
});
