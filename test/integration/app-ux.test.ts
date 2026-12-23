import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/index';
import { AUDIO_MAX_BYTES } from '../../src/lib/audio';
import { purge } from '../../src/jobs/retention';
import { getDb } from '../../src/db/client';
import { DAY } from '../../src/lib/time';
import {
  assign,
  call,
  createTestApp,
  newCourier,
  newOrder,
  ORIGIN,
  signUp,
  type TestApp,
} from '../helpers/app';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.dispose());

const M4A = Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20, 1, 2, 3, 4]);
const dataUrl = (bytes: Buffer, type = 'audio/mp4') =>
  `data:${type};base64,${bytes.toString('base64')}`;

async function ready(name: string) {
  const account = await signUp(t);
  const order = await newOrder(t, account);
  const courier = await newCourier(t, account, name);
  await assign(t, account, order.id, courier.id);
  return { account, order, courier };
}

const events = async (cookie: string, orderId: string) => {
  const detail = await call(t, 'GET', `/api/orders/${orderId}`, { cookie });
  return (detail.json as { order: { events: { type: string; detail: string }[] } }).order.events;
};

describe('pickup away from the point', () => {
  it('records the confirmation on the order timeline without blocking it', async () => {
    const ctx = await ready('Ana Lopes');
    const sent = await call(t, 'POST', `/api/courier/orders/${ctx.order.id}/pickup`, {
      token: ctx.courier.token,
      body: { offSite: true, distanceM: 820 },
    });
    expect(sent.status).toBe(200);
    const found = (await events(ctx.account.cookie, ctx.order.id)).filter(
      (e) => e.type === 'pickup_offsite',
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.detail).toBe('820 m');
  });

  it('records an unknown location, and nothing for a normal pickup', async () => {
    const unknown = await ready('Beto Reis');
    await call(t, 'POST', `/api/courier/orders/${unknown.order.id}/pickup`, {
      token: unknown.courier.token,
      body: { locationUnavailable: true },
    });
    expect(await events(unknown.account.cookie, unknown.order.id)).toContainEqual(
      expect.objectContaining({ type: 'pickup_offsite', detail: 'location_unavailable' }),
    );

    const normal = await ready('Caio Dias');
    await call(t, 'POST', `/api/courier/orders/${normal.order.id}/pickup`, {
      token: normal.courier.token,
      body: {},
    });
    const types = (await events(normal.account.cookie, normal.order.id)).map((e) => e.type);
    expect(types).toContain('picked_up');
    expect(types).not.toContain('pickup_offsite');
  });
});

describe('voice messages', () => {
  const send = (token: string, body: unknown) =>
    call(t, 'POST', '/api/courier/messages', { token, body });

  const download = (path: string, headers: Record<string, string>) =>
    app.request(ORIGIN + path, { headers }, t.env);

  it('stores, lists and serves a recording only to who takes part', async () => {
    const ctx = await ready('Duda Melo');
    const sent = await send(ctx.courier.token, { audio: dataUrl(M4A), durationMs: 2400 });
    expect(sent.status).toBe(201);
    const { message } = sent.json as unknown as {
      message: { id: string; kind: string; durationMs: number; audioType: string; body: string };
    };
    expect(message).toMatchObject({
      kind: 'audio',
      durationMs: 2400,
      audioType: 'audio/mp4',
      body: '',
    });
    const list = await call(t, 'GET', `/api/couriers/${ctx.courier.id}/messages`, {
      cookie: ctx.account.cookie,
    });
    expect(list.json).toMatchObject({ unread: 1 });
    expect(JSON.stringify(list.json)).not.toContain(M4A.toString('base64'));

    const own = await download(`/api/courier/messages/${message.id}/audio`, {
      authorization: `Bearer ${ctx.courier.token}`,
      'x-device-id': ctx.courier.device,
    });
    expect(own.status).toBe(200);
    expect(own.headers.get('content-type')).toBe('audio/mp4');
    expect(Buffer.from(await own.arrayBuffer())).toEqual(M4A);
    const central = await download(`/api/chat/messages/${message.id}/audio`, {
      cookie: ctx.account.cookie,
    });
    expect(central.status).toBe(200);

    const other = await ready('Elisa Cruz');
    const stranger = await download(`/api/courier/messages/${message.id}/audio`, {
      authorization: `Bearer ${other.courier.token}`,
      'x-device-id': other.courier.device,
    });
    expect(stranger.status).toBe(404);
    const elsewhere = await download(`/api/chat/messages/${message.id}/audio`, {
      cookie: other.account.cookie,
    });
    expect(elsewhere.status).toBe(404);
    expect((await download(`/api/chat/messages/${message.id}/audio`, {})).status).toBe(401);
  });

  it('lets the central answer with a recording on an order', async () => {
    const ctx = await ready('Fabio Nunes');
    const sent = await call(t, 'POST', `/api/orders/${ctx.order.id}/messages`, {
      cookie: ctx.account.cookie,
      body: { audio: dataUrl(M4A, 'audio/webm;codecs=opus'), durationMs: 1000 },
    });
    expect(sent.status).toBe(201);
    expect(await events(ctx.account.cookie, ctx.order.id)).toContainEqual(
      expect.objectContaining({ type: 'chat', detail: 'dispatch: audio' }),
    );
  });

  it('refuses other bytes, oversize, over-long and mixed payloads', async () => {
    const ctx = await ready('Gil Prado');
    const token = ctx.courier.token;
    const fake = await send(token, {
      audio: dataUrl(Buffer.from('<svg onload=1></svg>')),
      durationMs: 1000,
    });
    expect(fake.status).toBe(415);
    const big = Buffer.alloc(AUDIO_MAX_BYTES + 10);
    M4A.copy(big);
    expect((await send(token, { audio: dataUrl(big), durationMs: 1000 })).status).toBe(413);
    expect((await send(token, { audio: dataUrl(M4A), durationMs: 600_000 })).status).toBe(400);
    expect((await send(token, { audio: dataUrl(M4A) })).status).toBe(400);
    expect((await send(token, { body: 'oi', audio: dataUrl(M4A), durationMs: 1000 })).status).toBe(
      400,
    );
  });
});

describe('seven day chat window', () => {
  const age = (id: string, days: number) =>
    t.db
      .prepare('UPDATE chat_messages SET at = ?1 WHERE id = ?2')
      .bind(Date.now() - days * DAY, id)
      .run();
  const exists = async (id: string) =>
    !!(await t.db.prepare('SELECT id FROM chat_messages WHERE id = ?1').bind(id).first());

  async function voice(token: string): Promise<string> {
    const sent = await call(t, 'POST', '/api/courier/messages', {
      token,
      body: { audio: dataUrl(M4A), durationMs: 1000 },
    });
    return (sent.json as unknown as { message: { id: string } }).message.id;
  }

  it('shows a 6 day old message; hides and deletes an 8 day old one with its audio', async () => {
    const ctx = await ready('Hugo Lima');
    const recent = await voice(ctx.courier.token);
    const stale = await voice(ctx.courier.token);
    await age(recent, 6);
    await age(stale, 8);
    const unread = await call(t, 'GET', '/api/chat/unread', { cookie: ctx.account.cookie });
    expect(unread.json).toMatchObject({ total: 1 });
    const audio = await call(t, 'GET', `/api/chat/messages/${stale}/audio`, {
      cookie: ctx.account.cookie,
    });
    expect(audio.status).toBe(404);
    const list = await call(t, 'GET', '/api/courier/messages', { token: ctx.courier.token });
    const ids = (list.json as { messages: { id: string }[] }).messages.map((m) => m.id);
    expect(ids).toEqual([recent]);
    expect(await exists(stale)).toBe(false);
  });

  it('is purged by the daily job, timeline copies included', async () => {
    const ctx = await ready('Ivo Sales');
    const sent = await call(t, 'POST', `/api/orders/${ctx.order.id}/messages`, {
      cookie: ctx.account.cookie,
      body: { body: 'segredo antigo' },
    });
    const { id } = (sent.json as unknown as { message: { id: string } }).message;
    await age(id, 8);
    await t.db
      .prepare("UPDATE order_events SET at = ?1 WHERE type = 'chat' AND order_id = ?2")
      .bind(Date.now() - 8 * DAY, ctx.order.id)
      .run();
    await purge(getDb(t.env), 90, Date.now());
    expect(await exists(id)).toBe(false);
    expect(await events(ctx.account.cookie, ctx.order.id)).toContainEqual(
      expect.objectContaining({ type: 'chat', detail: '' }),
    );
  });
});

describe('driver history', () => {
  interface Page {
    business: string;
    items: { type: string; label: string; offSite: boolean; place: string; reason: string }[];
    nextCursor: string | null;
    totals: { pickups: number; delivered: number; failed: number };
    company: { pickups: number; delivered: number; failed: number };
  }
  const history = async (token: string, query = '') =>
    (await call(t, 'GET', `/api/courier/history${query}`, { token })).json as unknown as Page;

  it('lists own pickups and failures with totals, filters and pages', async () => {
    const ctx = await ready('Jade Costa');
    const second = await newOrder(t, ctx.account);
    await assign(t, ctx.account, second.id, ctx.courier.id);
    const post = (path: string, body: unknown) =>
      call(t, 'POST', `/api/courier/orders${path}`, { token: ctx.courier.token, body });
    await post(`/${ctx.order.id}/pickup`, { offSite: true, distanceM: 400 });
    await post(`/${second.id}/pickup`, {});
    await post(`/${second.id}/fail`, { reason: 'Recebedor ausente', code: 'absent' });
    const colleague = await ready('Kim Rocha');
    await call(t, 'POST', `/api/courier/orders/${colleague.order.id}/pickup`, {
      token: colleague.courier.token,
      body: {},
    });

    const all = await history(ctx.courier.token);
    expect(all.items.map((i) => i.type)).toEqual(['failed', 'pickup', 'pickup']);
    expect(all.totals).toEqual({ pickups: 2, delivered: 0, failed: 1 });
    expect(all.company).toEqual({ pickups: 2, delivered: 0, failed: 1 });
    expect(all.items[0]?.reason).toBe('Recebedor ausente');
    expect(all.items.filter((i) => i.offSite)).toHaveLength(1);

    const failed = await history(ctx.courier.token, '?status=failed');
    expect(failed.items).toHaveLength(1);
    const first = await history(ctx.courier.token, '?limit=2');
    expect(first.items).toHaveLength(2);
    const rest = await history(ctx.courier.token, `?limit=2&cursor=${first.nextCursor}`);
    expect(rest.items).toHaveLength(1);
    expect(rest.nextCursor).toBeNull();
    const future = await history(
      ctx.courier.token,
      `?from=${Date.now() + DAY}&to=${Date.now() + 2 * DAY}`,
    );
    expect(future.items).toHaveLength(0);
    expect((await call(t, 'GET', '/api/courier/history')).status).toBe(401);

    const central = await call(
      t,
      'GET',
      `/api/orders/history?period=7d&status=failed&courierId=${ctx.courier.id}`,
      { cookie: ctx.account.cookie },
    );
    expect((central.json as { items: unknown[] }).items).toHaveLength(1);
  });
});
