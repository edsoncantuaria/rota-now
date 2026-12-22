import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/index';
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

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const PNG_B64 = Buffer.from(PNG_BYTES).toString('base64');
const PNG_DATA_URL = `data:image/png;base64,${PNG_B64}`;
const SVG_DATA_URL = `data:image/svg+xml;base64,${Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="50"><path d="M2 40 L40 5 L110 30"/></svg>',
).toString('base64')}`;

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.dispose());

const courierPost = (token: string, path: string, body: unknown = {}) =>
  call(t, 'POST', `/api/courier${path}`, { token, body });

async function pickupOrder(name = 'Fernanda Lima') {
  const account = await signUp(t);
  const order = await newOrder(t, account);
  const courier = await newCourier(t, account, name);
  await assign(t, account, order.id, courier.id);
  expect((await courierPost(courier.token, `/orders/${order.id}/pickup`)).status).toBe(200);
  return { account, order, courier };
}

describe('proof of delivery', () => {
  it('locks after three wrong PINs and stores a complete POD', async () => {
    const locked = await pickupOrder('Gabi Torres');
    const body = {
      pin: locked.order.code === '0000' ? '1111' : '0000',
      receivedBy: 'Portaria',
      photo: PNG_DATA_URL,
      signature: SVG_DATA_URL,
      lat: -22.9068,
      lng: -43.1729,
    };
    const first = await courierPost(locked.courier.token, `/orders/${locked.order.id}/pod`, body);
    expect(first.status).toBe(422);
    expect(first.json).toMatchObject({ error: 'wrong_pin', attemptsLeft: 2 });
    const second = await courierPost(locked.courier.token, `/orders/${locked.order.id}/pod`, body);
    expect(second.status).toBe(422);
    expect(second.json).toMatchObject({ attemptsLeft: 1 });
    const third = await courierPost(locked.courier.token, `/orders/${locked.order.id}/pod`, body);
    expect(third.status).toBe(423);
    const correct = await courierPost(locked.courier.token, `/orders/${locked.order.id}/pod`, {
      ...body,
      pin: locked.order.code,
    });
    expect(correct.status).toBe(423);

    const ok = await pickupOrder('Hélio Matos');
    const deliveredAt = Date.now();
    const sent = await courierPost(ok.courier.token, `/orders/${ok.order.id}/pod`, {
      pin: ok.order.code,
      receivedBy: 'Maria Souza',
      photo: PNG_DATA_URL,
      signature: SVG_DATA_URL,
      lat: -22.9048,
      lng: -43.1735,
      capturedAt: deliveredAt,
    });
    expect(sent.status).toBe(200);

    const detail = await call(t, 'GET', `/api/orders/${ok.order.id}`, {
      cookie: ok.account.cookie,
    });
    const order = (detail.json as { order: Record<string, unknown> }).order;
    expect(order).toMatchObject({
      storedStatus: 'delivered',
      receivedBy: 'Maria Souza',
      pod: {
        receivedBy: 'Maria Souza',
        lat: -22.9048,
        lng: -43.1735,
        photoType: 'image/png',
        signatureType: 'image/svg+xml',
      },
    });
    expect((order.events as { type: string }[]).map((e) => e.type)).toEqual([
      'created',
      'assigned',
      'picked_up',
      'pod',
      'delivered',
    ]);
    expect(t.events.some((e) => e.event.type === 'pod')).toBe(true);

    const photo = await app.request(
      `${ORIGIN}/api/orders/${ok.order.id}/pod/photo`,
      { headers: { cookie: ok.account.cookie } },
      t.env,
    );
    expect(photo.status).toBe(200);
    expect(photo.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await photo.arrayBuffer())).toEqual(PNG_BYTES);
    const signature = await app.request(
      `${ORIGIN}/api/orders/${ok.order.id}/pod/signature`,
      { headers: { cookie: ok.account.cookie } },
      t.env,
    );
    expect(signature.status).toBe(200);
    expect(signature.headers.get('content-type')).toBe('image/svg+xml');

    const other = await signUp(t);
    expect(
      (await call(t, 'GET', `/api/orders/${ok.order.id}/pod`, { cookie: other.cookie })).status,
    ).toBe(404);
  });

  it('rejects malformed photos and unsafe signatures before burning PIN attempts', async () => {
    const ctx = await pickupOrder('Íris Batista');
    const base = {
      pin: ctx.order.code,
      receivedBy: 'Recepção',
      lat: -22.906,
      lng: -43.173,
    };
    const badPhoto = await courierPost(ctx.courier.token, `/orders/${ctx.order.id}/pod`, {
      ...base,
      photo: 'data:image/svg+xml;base64,' + Buffer.from('<svg></svg>').toString('base64'),
      signature: SVG_DATA_URL,
    });
    expect(badPhoto.status).toBe(415);
    expect(badPhoto.json).toMatchObject({ error: 'invalid_photo' });
    const badSignature = await courierPost(ctx.courier.token, `/orders/${ctx.order.id}/pod`, {
      ...base,
      photo: PNG_DATA_URL,
      signature:
        'data:image/svg+xml;base64,' +
        Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
        ).toString('base64'),
    });
    expect(badSignature.status).toBe(415);
    expect(badSignature.json).toMatchObject({ error: 'invalid_signature' });
    const stillOpen = await call(t, 'GET', `/api/orders/${ctx.order.id}`, {
      cookie: ctx.account.cookie,
    });
    expect(stillOpen.json).toMatchObject({ order: { storedStatus: 'picked_up' } });
  });
});

describe('dispatch <-> courier chat', () => {
  it('tracks unread messages per order and per courier thread', async () => {
    const account = await signUp(t);
    const order = await newOrder(t, account);
    const courier = await newCourier(t, account, 'Joana Pires');
    await assign(t, account, order.id, courier.id);

    const first = await call(t, 'POST', `/api/orders/${order.id}/messages`, {
      cookie: account.cookie,
      body: { body: 'Levar pela entrada lateral.' },
    });
    expect(first.status).toBe(201);
    const courierInbox = await call(t, 'GET', `/api/courier/orders/${order.id}/messages`, {
      token: courier.token,
    });
    expect(courierInbox.json).toMatchObject({ unread: 1 });
    expect((courierInbox.json as { messages: { body: string }[] }).messages[0]?.body).toBe(
      'Levar pela entrada lateral.',
    );
    const read = await call(t, 'POST', `/api/courier/orders/${order.id}/messages/read`, {
      token: courier.token,
    });
    expect(read.json).toMatchObject({ marked: 1 });

    const reply = await courierPost(courier.token, `/orders/${order.id}/messages`, {
      body: 'Ok, já estou indo.',
    });
    expect(reply.status).toBe(201);
    const unreadOverview = await call(t, 'GET', '/api/chat/unread', { cookie: account.cookie });
    expect(unreadOverview.json).toMatchObject({ total: 1 });
    const dispatchInbox = await call(t, 'GET', `/api/orders/${order.id}/messages`, {
      cookie: account.cookie,
    });
    expect(dispatchInbox.json).toMatchObject({ unread: 1 });
    expect(
      (await call(t, 'POST', `/api/orders/${order.id}/messages/read`, { cookie: account.cookie }))
        .json,
    ).toMatchObject({ marked: 1 });

    const thread = await call(t, 'POST', `/api/couriers/${courier.id}/messages`, {
      cookie: account.cookie,
      body: { body: 'Bom turno!' },
    });
    expect(thread.status).toBe(201);
    const courierThread = await call(t, 'GET', '/api/courier/messages', { token: courier.token });
    expect(courierThread.json).toMatchObject({ unread: 1 });

    const detail = await call(t, 'GET', `/api/orders/${order.id}`, { cookie: account.cookie });
    const events = (detail.json as { order: { events: { type: string }[] } }).order.events;
    expect(events.filter((e) => e.type === 'chat')).toHaveLength(2);
    expect(t.events.some((e) => e.event.type === 'chat')).toBe(true);
  });
});

describe('rich occurrences', () => {
  it('records reason, note and photo, and lists them for dispatch', async () => {
    const ctx = await pickupOrder('Karla Nunes');
    const sent = await courierPost(ctx.courier.token, `/orders/${ctx.order.id}/issue`, {
      reason: 'damaged',
      note: 'Embalagem violada',
      photo: PNG_DATA_URL,
      lat: -22.905,
      lng: -43.174,
    });
    expect(sent.status).toBe(200);
    const { id } = sent.json as unknown as { id: string };
    const list = await call(t, 'GET', `/api/orders/${ctx.order.id}/occurrences`, {
      cookie: ctx.account.cookie,
    });
    const occurrences = (list.json as { occurrences: Record<string, unknown>[] }).occurrences;
    expect(occurrences).toHaveLength(1);
    expect(occurrences[0]).toMatchObject({
      reason: 'damaged',
      note: 'Embalagem violada',
      photoUrl: `/api/orders/${ctx.order.id}/occurrences/${id}/photo`,
    });
    const photo = await call(t, 'GET', `/api/orders/${ctx.order.id}/occurrences/${id}/photo`, {
      cookie: ctx.account.cookie,
    });
    expect(photo.status).toBe(200);
    expect(photo.headers.get('content-type')).toBe('image/png');
  });
});
