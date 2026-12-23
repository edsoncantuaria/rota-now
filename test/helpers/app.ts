/* The real app on a throw-away local D1, with the live hub replaced by a recorder. */
import { readdirSync, readFileSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { app } from '../../src/index';
import type { Env } from '../../src/env';

export const ORIGIN = 'http://rotanow.test';
const devices = new Map<string, string>();

export async function createTestApp(overrides: Partial<Env> = {}) {
  const proxy = await getPlatformProxy<{ DB: D1Database }>({
    configPath: 'test/helpers/wrangler.test.toml',
    persist: false,
  });
  const { DB } = proxy.env;
  for (const file of readdirSync('migrations').filter((f) => f.endsWith('.sql'))) {
    const statements = readFileSync(`migrations/${file}`, 'utf8').split('--> statement-breakpoint');
    for (const statement of statements) await DB.prepare(statement).run();
  }
  const events: { businessId: string; event: Record<string, unknown> }[] = [];
  const LIVE = {
    idFromName: (name: string) => name,
    get: (businessId: string) => ({
      fetch: async (_url: string, init: { body: string }) => {
        events.push({ businessId, event: JSON.parse(init.body) });
        return new Response(null, { status: 204 });
      },
    }),
  } as unknown as DurableObjectNamespace;
  const env: Env = { DB, LIVE, ASSETS: {} as Fetcher, APP_URL: ORIGIN, ...overrides };

  return { env, events, db: DB, dispose: () => proxy.dispose() };
}

export type TestApp = Awaited<ReturnType<typeof createTestApp>>;

interface Options {
  body?: unknown;
  /** Body sent exactly as given (webhook signatures cover the raw bytes). */
  raw?: string;
  cookie?: string;
  token?: string;
  /** Installation id sent with a token; defaults to the one the helper enrolled it with. */
  device?: string;
  ip?: string;
  headers?: Record<string, string>;
}

export async function call(t: TestApp, method: string, path: string, options: Options = {}) {
  const headers: Record<string, string> = { ...options.headers };
  if (options.body !== undefined || options.raw !== undefined)
    headers['content-type'] = 'application/json';
  if (options.cookie) headers.cookie = options.cookie;
  if (options.token) {
    headers.authorization = `Bearer ${options.token}`;
    const device = options.device ?? devices.get(options.token);
    if (device) headers['x-device-id'] = device;
  }
  if (options.ip) headers['cf-connecting-ip'] = options.ip;
  const response = await app.request(
    ORIGIN + path,
    {
      method,
      headers,
      body: options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
    },
    t.env,
  );
  const text = await response.text();
  let json: Record<string, never> | null = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Not every response is JSON (CSV export).
  }
  return {
    status: response.status,
    text,
    json: json as never,
    headers: response.headers,
    cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '',
  };
}

let counter = 0;

/** Places a test business registers for itself: new accounts start with none. */
export const TEST_PLACES = [
  { name: 'CD Centro', address: 'R. da Carioca, 45, Centro', lat: -22.9062, lng: -43.1784 },
  { name: 'CD Botafogo', address: 'R. Voluntários da Pátria, 180', lat: -22.9522, lng: -43.1831 },
];

/** A registered business with its session cookie and two registered places. */
export async function signUp(t: TestApp) {
  counter += 1;
  const email = `owner${counter}@example.com`;
  const res = await call(t, 'POST', '/api/auth/register', {
    body: { business: `Business ${counter}`, name: 'Owner', email, password: 'a-good-password' },
    ip: `10.0.0.${counter}`,
  });
  for (const place of TEST_PLACES)
    await call(t, 'POST', '/api/stores', { cookie: res.cookie, body: place });
  const queue = await call(t, 'GET', '/api/orders', { cookie: res.cookie });
  const { stores } = queue.json as unknown as { stores: { id: string; name: string }[] };
  return { cookie: res.cookie, email, storeId: stores[0]?.id ?? '' };
}

export type Account = Awaited<ReturnType<typeof signUp>>;

export async function newOrder(t: TestApp, account: Account, extra: Record<string, unknown> = {}) {
  const res = await call(t, 'POST', '/api/orders', {
    cookie: account.cookie,
    body: {
      customer: 'Ana Prado',
      customerPhone: '(21) 98888-7777',
      address: 'R. do Mercado, 10',
      region: 'centro',
      storeId: account.storeId,
      note: '',
      ...extra,
    },
  });
  const data = res.json as unknown as { order: { id: string }; deliveryCode: string };
  return { id: data.order.id, code: data.deliveryCode };
}

/** Creates a courier and trades the invite for a device token. */
export async function newCourier(t: TestApp, account: Account, name = 'Davi Arantes') {
  const created = await call(t, 'POST', '/api/couriers', {
    cookie: account.cookie,
    body: { name, phone: '21977776666', vehicle: 'moto' },
  });
  const { id, invite } = created.json as unknown as { id: string; invite: string };
  const enrolled = await call(t, 'POST', '/api/courier/enroll', {
    body: { invite, consent: true, consentVersion: '1', deviceId: `device-${id}` },
    ip: `10.1.0.${(counter += 1)}`,
  });
  const { token } = enrolled.json as unknown as { token: string };
  devices.set(token, `device-${id}`);
  return { id, invite, token, device: `device-${id}` };
}

/** The driver accepts the change the central is waiting on. */
export async function acceptProposal(t: TestApp, courier: { token: string }) {
  const route = await call(t, 'GET', '/api/courier/route', { token: courier.token });
  const { proposal } = route.json as unknown as { proposal: { id: string } | null };
  if (!proposal) throw new Error('no pending proposal');
  return call(t, 'POST', `/api/courier/route/proposals/${proposal.id}/accept`, {
    token: courier.token,
    body: {},
  });
}

export const assign = (
  t: TestApp,
  account: Account,
  orderId: string,
  courierId: string,
  expectedCourierId: string | null = null,
) =>
  call(t, 'POST', `/api/orders/${orderId}/assign`, {
    cookie: account.cookie,
    body: { courierId, expectedCourierId },
  });
