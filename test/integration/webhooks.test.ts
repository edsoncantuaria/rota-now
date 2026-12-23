import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDb } from '../../src/db/client';
import { flushWebhooks, signPayload, webhookUrlAllowed } from '../../src/services/webhooks-out';
import { call, createTestApp, newOrder, signUp, type TestApp } from '../helpers/app';

interface Endpoints {
  endpoints: {
    id: string;
    events: string[];
    deliveries: {
      event: string;
      status: string;
      attempts: number;
      responseStatus: number | null;
    }[];
  }[];
}

describe('signed webhooks', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.dispose());

  const create = (cookie: string, url: string, events = ['order.created']) =>
    call(t, 'POST', '/api/integrations/webhooks', { cookie, body: { url, events } });
  const list = async (cookie: string) =>
    (await call(t, 'GET', '/api/integrations/webhooks', { cookie })).json as unknown as Endpoints;

  it('accepts only https public addresses', () => {
    expect(webhookUrlAllowed('https://erp.example.com/hook', false)).toBe(true);
    for (const url of [
      'http://erp.example.com',
      'https://localhost/x',
      'https://10.0.0.1/x',
      'https://192.168.1.2/x',
      'https://[::1]/x',
      'https://user:pass@example.com',
      'ftp://example.com',
    ])
      expect(webhookUrlAllowed(url, false), url).toBe(false);
  });

  it('delivers subscribed events signed with the secret shown once, then retries failures', async () => {
    const account = await signUp(t);
    const created = await create(account.cookie, 'https://erp.example.com/hook');
    expect(created.status).toBe(201);
    const { secret } = created.json as unknown as { secret: string };
    expect(secret).toMatch(/^whsec_/);
    expect(JSON.stringify(await list(account.cookie))).not.toContain(secret);

    await newOrder(t, account);
    const sent: { body: string; headers: Headers }[] = [];
    let status = 500;
    const request = async (_url: string | URL | Request, init?: RequestInit) => {
      sent.push({ body: String(init?.body), headers: new Headers(init?.headers) });
      return new Response(null, { status });
    };
    const now = Date.now() + 1000;
    await flushWebhooks(getDb(t.env), t.env, now, request);
    expect(sent).toHaveLength(1);
    const first = sent[0]!;
    expect(first.headers.get('x-rotanow-event')).toBe('order.created');
    const signature = first.headers.get('x-rotanow-signature') ?? '';
    const stamp = Number(/^t=(\d+),/.exec(signature)?.[1]);
    expect(signature).toBe(await signPayload(secret, stamp, first.body));
    expect((await list(account.cookie)).endpoints[0]?.deliveries[0]).toMatchObject({
      status: 'pending',
      attempts: 1,
      responseStatus: 500,
    });

    await flushWebhooks(getDb(t.env), t.env, now + 1000, request);
    expect(sent).toHaveLength(1);
    status = 204;
    await flushWebhooks(getDb(t.env), t.env, now + 2 * 60_000, request);
    expect(sent).toHaveLength(2);
    expect((await list(account.cookie)).endpoints[0]?.deliveries[0]).toMatchObject({
      status: 'ok',
      attempts: 2,
    });
  });

  it('is isolated between companies, limited to 5 and removable', async () => {
    const account = await signUp(t);
    const other = await signUp(t);
    for (let i = 0; i < 5; i += 1)
      expect((await create(account.cookie, `https://example.com/${i}`)).status).toBe(201);
    expect((await create(account.cookie, 'https://example.com/6')).status).toBe(409);
    expect((await create(account.cookie, 'http://example.com')).status).toBe(400);
    const [endpoint] = (await list(account.cookie)).endpoints;
    expect((await list(other.cookie)).endpoints).toEqual([]);
    const path = `/api/integrations/webhooks/${endpoint!.id}`;
    expect((await call(t, 'DELETE', path, { cookie: other.cookie })).status).toBe(404);
    expect((await call(t, 'DELETE', path, { cookie: account.cookie })).status).toBe(200);
    expect((await list(account.cookie)).endpoints).toHaveLength(4);
  });
});
