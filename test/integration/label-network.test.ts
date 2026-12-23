import { createServer, type Server, type Socket } from 'node:net';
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

const PORT = 9107;
const received: string[] = [];
let answer = '\u0002ZD421-203dpi ZPL,V84.20.1Z,8,8176KB\u0003\r\n';
let printer: Server;
let t: TestApp;

const listen = (server: Server, port: number) =>
  new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));

/** Waits until the fake printer finished reading a job. */
const nextJob = async (count: number) => {
  for (let i = 0; i < 100 && received.length < count; i += 1)
    await new Promise((r) => setTimeout(r, 20));
  return received.at(-1) ?? '';
};

beforeAll(async () => {
  printer = createServer((socket: Socket) => {
    let data = '';
    socket.on('error', () => undefined);
    socket.on('data', (chunk) => {
      data += chunk.toString('utf8');
      if (data.startsWith('~HI')) socket.write(answer);
    });
    socket.on('end', () => received.push(data));
  });
  await listen(printer, PORT);
  t = await createTestApp({ PRINTER_TEST_LOOPBACK: '1' });
});
afterAll(async () => {
  printer.close();
  await t.dispose();
});

const post = (account: Account, path: string, body: unknown, app: TestApp = t) =>
  call(app, 'POST', `/api/labels/${path}`, { cookie: account.cookie, body });

const fake = { host: '127.0.0.1', port: PORT };

describe('network label printing', () => {
  it('needs a session on both routes', async () => {
    for (const path of ['test-printer', 'print-network'])
      expect((await call(t, 'POST', `/api/labels/${path}`, { body: fake })).status).toBe(401);
  });

  it('identifies the printer and returns nothing but the model', async () => {
    const account = await signUp(t);
    const res = await post(account, 'test-printer', fake);
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ ok: true, model: 'ZD421-203dpi ZPL' });
  });

  it('never echoes what a non-printer answers', async () => {
    const account = await signUp(t);
    const before = answer;
    answer = 'secret-banner of another service\r\n';
    const res = await post(account, 'test-printer', fake);
    answer = before;
    expect(res.json).toEqual({ ok: true, model: null });
    expect(res.text).not.toContain('secret');
  });

  it('builds the ZPL on the server from the loads of this business only', async () => {
    const account = await signUp(t);
    const order = await newOrder(t, account);
    const jobs = received.length;
    const res = await post(account, 'print-network', {
      ...fake,
      orderIds: [order.id],
      size: '100x50',
      lang: 'pt-BR',
      zpl: '^XA^HH^XZ',
    });
    expect(res.json).toEqual({ ok: true, count: 1 });
    const job = await nextJob(jobs + 1);
    expect(job.startsWith('^XA')).toBe(true);
    expect(job).toContain('^LL400');
    expect(job).toContain('PRAZO');
    expect(job).not.toContain('^HH');

    const stranger = await signUp(t);
    const other = await post(stranger, 'print-network', { ...fake, orderIds: [order.id] });
    expect(other.status).toBe(404);
  });

  it('limits the batch like the other label routes', async () => {
    const account = await signUp(t);
    const orderIds = Array.from({ length: 101 }, () => crypto.randomUUID());
    expect((await post(account, 'print-network', { ...fake, orderIds })).status).toBe(400);
    expect((await post(account, 'print-network', fake)).status).toBe(400);
  });

  it.each([
    ['169.254.169.254', 9100],
    ['0.0.0.0', 9100],
    ['localhost', 9100],
    ['[::1]', 9100],
    ['8.8.8.8', 22],
    ['8.8.8.8', 80],
  ])('refuses %s:%i without connecting', async (host, port) => {
    const account = await signUp(t);
    const res = await post(account, 'test-printer', { host, port });
    expect(res.status).toBe(400);
    expect(res.json).toEqual({ error: 'printer_invalid' });
  });

  it('refuses loopback and private networks unless the installation allows them', async () => {
    const strict = await createTestApp();
    try {
      const account = await signUp(strict);
      const loop = await post(account, 'test-printer', fake, strict);
      expect(loop.json).toEqual({ error: 'printer_invalid' });
      const lan = await post(account, 'test-printer', { host: '192.168.0.50' }, strict);
      expect(lan.json).toEqual({ error: 'printer_private' });
    } finally {
      await strict.dispose();
    }
  });

  it('answers one generic error when the printer cannot be reached', async () => {
    const account = await signUp(t);
    const order = await newOrder(t, account);
    const closed = { host: '127.0.0.1', port: 9108 };
    for (const [path, body] of [
      ['test-printer', closed],
      ['print-network', { ...closed, orderIds: [order.id] }],
    ] as const) {
      const res = await post(account, path, body);
      expect(res.status).toBe(502);
      expect(res.json).toEqual({ error: 'printer_unreachable' });
    }
  });

  it('gives up on an address that never answers', async () => {
    const open = await createTestApp({ PRINTER_ALLOW_PRIVATE: '1' });
    try {
      const account = await signUp(open);
      const started = Date.now();
      const res = await post(account, 'test-printer', { host: '10.255.255.1' }, open);
      expect(res.json).toEqual({ error: 'printer_unreachable' });
      expect(Date.now() - started).toBeLessThan(8_000);
    } finally {
      await open.dispose();
    }
  });

  it('slows down repeated attempts', async () => {
    const account = await signUp(t);
    const statuses: number[] = [];
    for (let i = 0; i < 21; i += 1)
      statuses.push((await post(account, 'test-printer', fake)).status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(20);
    expect(statuses.at(-1)).toBe(429);
  });

  it('keeps the public demo from printing over the internet', async () => {
    const demo = await createTestApp({ SEED_DEMO: '1' });
    try {
      const login = await call(demo, 'POST', '/api/auth/demo');
      const res = await call(demo, 'POST', '/api/labels/test-printer', {
        cookie: login.cookie,
        body: { host: '8.8.8.8' },
      });
      expect(res.json).toEqual({ error: 'demo_forbidden' });
    } finally {
      await demo.dispose();
    }
  });

  it('gives a driver the label of a load they carry, and no other', async () => {
    const account = await signUp(t);
    const courier = await newCourier(t, account);
    const mine = await newOrder(t, account);
    const theirs = await newOrder(t, account);
    await assign(t, account, mine.id, courier.id);
    const get = (id: string, query = '') =>
      call(t, 'GET', `/api/courier/orders/${id}/label${query}`, { token: courier.token });
    const res = await get(mine.id, '?size=100x50&lang=es');
    const { labels } = res.json as unknown as { labels: { zpl: string; code: string }[] };
    expect(labels[0]!.zpl).toContain('^LL400');
    expect(labels[0]!.zpl).toContain(labels[0]!.code);
    expect((await get(theirs.id)).status).toBe(404);
    expect((await get(mine.id, '?size=9x9')).status).toBe(400);
    expect((await call(t, 'GET', `/api/courier/orders/${mine.id}/label`)).status).toBe(401);
  });
});
