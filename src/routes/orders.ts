import { Hono } from 'hono';
import {
  assignInput,
  chatInput,
  historyQuery,
  importInput,
  orderInput,
  rescheduleInput,
  statusTransitionInput,
} from '../domain/validation';
import { getDb } from '../db/client';
import { isDemoAccount } from '../demo';
import { advanceDemo } from '../seed/demo-motion';
import type { AppBindings } from '../env';
import { notify } from '../live/notify';
import { resolveOrderAlerts } from '../services/alerts';
import {
  listMessages,
  markRead,
  resolveOrderThread,
  sendMessage,
  unreadCount,
} from '../services/chat';
import { historyCsv, historyFor } from '../services/history';
import { geocodeConfig, searchAddress } from '../services/geocode';
import { importOrders } from '../services/imports';
import { exportOrders, ordersCsv } from '../services/orders-export';
import { listOccurrences, occurrenceAsset } from '../services/occurrences';
import { loadContext, toCourierDto, toOrderDetail, toOrderDto } from '../services/order-dto';
import { paymentSummary } from './payments';
import {
  assignOrder,
  cancelOrder,
  candidatesFor,
  createOrder,
  findOrder,
  listOrders,
  recordEvent,
  rescheduleOrder,
  transitionOrder,
} from '../services/orders';
import { podOfOrder, readPODAsset } from '../services/pod';
import { pushTrackingOrder } from '../services/tracking';
import { readBody } from './http';

export const orderRoutes = new Hono<AppBindings>();

const ASSIGN_STATUS = {
  not_found: 404,
  invalid_state: 409,
  conflict: 409,
  courier_unavailable: 409,
  courier_busy: 409,
} as const;

orderRoutes.get('/', async (c) => {
  const { businessId } = c.get('user');
  const db = getDb(c.env);
  const now = Date.now();
  if (isDemoAccount(c.env, c.get('user').email)) await advanceDemo(db, businessId, now);
  const [rows, ctx] = await Promise.all([listOrders(db, businessId), loadContext(db, businessId)]);
  return c.json({
    now,
    orders: rows.map((o) => toOrderDto(o, ctx, now)),
    couriers: [...ctx.couriers.values()]
      .filter((x) => x.state !== 'removed')
      .map((x) => toCourierDto(x, ctx.gpsFlags)),
    // One-off pickups belong to their delivery only, not to the list of places.
    stores: [...ctx.stores.values()]
      .filter((s) => s.kind !== 'adhoc' && s.active === 1)
      .map(({ id, name, lat, lng, address, kind }) => ({ id, name, lat, lng, address, kind })),
    payments: paymentSummary(c.env),
  });
});

orderRoutes.post('/', async (c) => {
  const { businessId } = c.get('user');
  const body = await readBody(c, orderInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env);
  const created = await createOrder(db, businessId, body.data, Date.now());
  if ('error' in created) return c.json({ error: created.error }, 404);
  await notify(c.env, businessId, { type: 'order', orderId: created.order.id });
  const ctx = await loadContext(db, businessId);
  return c.json(
    { order: toOrderDto(created.order, ctx, Date.now()), deliveryCode: created.code },
    201,
  );
});

orderRoutes.get('/history', async (c) => {
  const { businessId } = c.get('user');
  const parsed = historyQuery.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: 'invalid_data' }, 400);
  return c.json({ items: await historyFor(getDb(c.env), businessId, parsed.data, Date.now()) });
});

orderRoutes.get('/history.csv', async (c) => {
  const { businessId } = c.get('user');
  const parsed = historyQuery.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: 'invalid_data' }, 400);
  const csv = historyCsv(await historyFor(getDb(c.env), businessId, parsed.data, Date.now()));
  return c.body(csv, 200, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': 'attachment; filename="rotanow-history.csv"',
  });
});

orderRoutes.get('/export', async (c) => {
  const { businessId } = c.get('user');
  const rows = await exportOrders(getDb(c.env), businessId);
  const format = c.req.query('format') === 'csv' ? 'csv' : 'json';
  if (format === 'csv')
    return c.body(ordersCsv(rows), 200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="rotanow-orders.csv"',
    });
  return c.json({ orders: rows }, 200, {
    'content-disposition': 'attachment; filename="rotanow-orders.json"',
  });
});

orderRoutes.post('/import', async (c) => {
  const { businessId } = c.get('user');
  const body = await readBody(c, importInput);
  if ('response' in body) return body.response;
  const report = await importOrders(
    getDb(c.env),
    businessId,
    body.data.format,
    body.data.data,
    body.data.dryRun,
    Date.now(),
    async (address) => {
      const [found] = (await searchAddress(geocodeConfig(c.env), address)) ?? [];
      return found ? { lat: found.lat, lng: found.lng } : null;
    },
  );
  return c.json(report);
});

orderRoutes.get('/:id', async (c) => {
  const { businessId } = c.get('user');
  const db = getDb(c.env);
  const order = await findOrder(db, businessId, c.req.param('id'));
  if (!order) return c.json({ error: 'not_found' }, 404);
  const pod = await podOfOrder(db, businessId, order.id);
  const detail = await toOrderDetail(db, order, await loadContext(db, businessId), Date.now());
  return c.json({
    order: {
      ...detail,
      pod: pod
        ? {
            receivedBy: pod.receivedBy,
            lat: pod.lat,
            lng: pod.lng,
            capturedAt: pod.capturedAt,
            photoType: pod.photoType,
            signatureType: pod.signatureType,
            photoUrl: `/api/orders/${order.id}/pod/photo`,
            signatureUrl: `/api/orders/${order.id}/pod/signature`,
          }
        : null,
    },
  });
});

orderRoutes.get('/:id/candidates', async (c) => {
  const { businessId } = c.get('user');
  const db = getDb(c.env);
  const order = await findOrder(db, businessId, c.req.param('id'));
  if (!order) return c.json({ error: 'not_found' }, 404);
  return c.json({ candidates: await candidatesFor(db, businessId, order, Date.now()) });
});

orderRoutes.post('/:id/assign', async (c) => {
  const { businessId } = c.get('user');
  const body = await readBody(c, assignInput);
  if ('response' in body) return body.response;
  const id = c.req.param('id');
  const db = getDb(c.env);
  const before = await findOrder(db, businessId, id);
  const result = await assignOrder(db, businessId, id, body.data, Date.now());
  if (result !== 'ok') return c.json({ error: result }, ASSIGN_STATUS[result]);
  const now = Date.now();
  await notify(c.env, businessId, { type: 'order', orderId: id });
  await notify(
    c.env,
    businessId,
    {
      type: 'order_assigned',
      courierId: body.data.courierId,
      orderId: id,
      assignedAt: now,
    },
    { channels: ['courier'], courierId: body.data.courierId },
  );
  if (before?.courierId && before.courierId !== body.data.courierId)
    await notify(
      c.env,
      businessId,
      { type: 'order_canceled', courierId: before.courierId, orderId: id },
      { channels: ['courier'], courierId: before.courierId },
    );
  await pushTrackingOrder(db, c.env, id, now);
  return c.json({ ok: true });
});

orderRoutes.post('/:id/cancel', async (c) => {
  const { businessId } = c.get('user');
  const id = c.req.param('id');
  const db = getDb(c.env);
  const order = await findOrder(db, businessId, id);
  const result = await cancelOrder(db, businessId, id, Date.now());
  if (result !== 'ok') return c.json({ error: result }, result === 'not_found' ? 404 : 409);
  const now = Date.now();
  await resolveOrderAlerts(db, businessId, id, now);
  await notify(c.env, businessId, { type: 'order', orderId: id });
  if (order?.courierId)
    await notify(
      c.env,
      businessId,
      { type: 'order_canceled', courierId: order.courierId, orderId: id },
      { channels: ['courier'], courierId: order.courierId },
    );
  await pushTrackingOrder(db, c.env, id, now);
  return c.json({ ok: true });
});

const RESCHEDULE_STATUS = {
  not_found: 404,
  invalid_state: 409,
  conflict: 409,
  past_due: 400,
} as const;

orderRoutes.post('/:id/reschedule', async (c) => {
  const { businessId } = c.get('user');
  const body = await readBody(c, rescheduleInput);
  if ('response' in body) return body.response;
  const id = c.req.param('id');
  const db = getDb(c.env);
  const now = Date.now();
  const result = await rescheduleOrder(db, businessId, id, body.data, now);
  if (result !== 'ok') return c.json({ error: result }, RESCHEDULE_STATUS[result]);
  await notify(c.env, businessId, { type: 'order', orderId: id });
  await pushTrackingOrder(db, c.env, id, now);
  return c.json({ ok: true });
});

const TRANSITION_STATUS = {
  not_found: 404,
  invalid_state: 409,
  conflict: 409,
} as const;

orderRoutes.post('/:id/transition', async (c) => {
  const { businessId } = c.get('user');
  const body = await readBody(c, statusTransitionInput);
  if ('response' in body) return body.response;
  const id = c.req.param('id');
  const db = getDb(c.env);
  const now = Date.now();
  const result = await transitionOrder(db, businessId, id, body.data, now);
  if (result !== 'ok') return c.json({ error: result }, TRANSITION_STATUS[result]);
  await notify(c.env, businessId, { type: 'order', orderId: id });
  const order = await findOrder(db, businessId, id);
  if (order?.courierId) {
    const target = { channels: ['courier'] as 'courier'[], courierId: order.courierId };
    if (order.status === 'canceled')
      await notify(
        c.env,
        businessId,
        { type: 'order_canceled', courierId: order.courierId, orderId: id },
        target,
      );
    else await notify(c.env, businessId, { type: 'order', orderId: id }, target);
  }
  if (order && ['delivered', 'canceled', 'failed'].includes(order.status))
    await resolveOrderAlerts(db, businessId, id, now);
  await pushTrackingOrder(db, c.env, id, now);
  return c.json({
    ok: true,
    order: order ? await toOrderDtoWithContext(db, businessId, order, now) : null,
  });
});

async function toOrderDtoWithContext(
  db: ReturnType<typeof getDb>,
  businessId: string,
  order: NonNullable<Awaited<ReturnType<typeof findOrder>>>,
  now: number,
) {
  const ctx = await loadContext(db, businessId);
  return toOrderDto(order, ctx, now);
}

orderRoutes.get('/:id/pod', async (c) => {
  const { businessId } = c.get('user');
  const pod = await podOfOrder(getDb(c.env), businessId, c.req.param('id'));
  if (!pod) return c.json({ error: 'not_found' }, 404);
  return c.json({
    pod: {
      receivedBy: pod.receivedBy,
      lat: pod.lat,
      lng: pod.lng,
      capturedAt: pod.capturedAt,
      createdAt: pod.createdAt,
      photoType: pod.photoType,
      signatureType: pod.signatureType,
      photoUrl: `/api/orders/${pod.orderId}/pod/photo`,
      signatureUrl: `/api/orders/${pod.orderId}/pod/signature`,
    },
  });
});

orderRoutes.get('/:id/pod/photo', async (c) => {
  const { businessId } = c.get('user');
  const pod = await podOfOrder(getDb(c.env), businessId, c.req.param('id'));
  if (!pod) return c.json({ error: 'not_found' }, 404);
  const asset = await readPODAsset(c.env, {
    data: pod.photoData,
    type: pod.photoType,
    key: pod.photoKey,
  });
  if (!asset) return c.json({ error: 'not_found' }, 404);
  return new Response(asset.bytes, {
    headers: {
      'content-type': asset.type,
      'cache-control': 'private, max-age=3600',
      'x-content-type-options': 'nosniff',
    },
  });
});

orderRoutes.get('/:id/pod/signature', async (c) => {
  const { businessId } = c.get('user');
  const pod = await podOfOrder(getDb(c.env), businessId, c.req.param('id'));
  if (!pod) return c.json({ error: 'not_found' }, 404);
  const asset = await readPODAsset(c.env, {
    data: pod.signatureData,
    type: pod.signatureType,
    key: pod.signatureKey,
  });
  if (!asset) return c.json({ error: 'not_found' }, 404);
  return new Response(asset.bytes, {
    headers: {
      'content-type': asset.type,
      'cache-control': 'private, max-age=3600',
      'x-content-type-options': 'nosniff',
    },
  });
});

orderRoutes.get('/:id/occurrences', async (c) => {
  const { businessId } = c.get('user');
  const db = getDb(c.env);
  const order = await findOrder(db, businessId, c.req.param('id'));
  if (!order) return c.json({ error: 'not_found' }, 404);
  return c.json({ occurrences: await listOccurrences(db, businessId, order.id) });
});

orderRoutes.get('/:id/occurrences/:occurrenceId/photo', async (c) => {
  const { businessId } = c.get('user');
  const db = getDb(c.env);
  const order = await findOrder(db, businessId, c.req.param('id'));
  if (!order) return c.json({ error: 'not_found' }, 404);
  const occurrence = await occurrenceAsset(db, businessId, order.id, c.req.param('occurrenceId'));
  if (!occurrence) return c.json({ error: 'not_found' }, 404);
  const asset = await readPODAsset(c.env, {
    data: occurrence.photoData,
    type: occurrence.photoType,
    key: occurrence.photoKey,
  });
  if (!asset) return c.json({ error: 'not_found' }, 404);
  return new Response(asset.bytes, {
    headers: {
      'content-type': asset.type,
      'cache-control': 'private, max-age=3600',
      'x-content-type-options': 'nosniff',
    },
  });
});

orderRoutes.get('/:id/messages', async (c) => {
  const { businessId } = c.get('user');
  const db = getDb(c.env);
  const order = await findOrder(db, businessId, c.req.param('id'));
  if (!order) return c.json({ error: 'not_found' }, 404);
  if (!order.courierId) return c.json({ messages: [], unread: 0 });
  const thread = { businessId, courierId: order.courierId, orderId: order.id };
  return c.json({
    messages: await listMessages(db, thread),
    unread: await unreadCount(db, thread, 'dispatch'),
  });
});

orderRoutes.post('/:id/messages', async (c) => {
  const user = c.get('user');
  const body = await readBody(c, chatInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env);
  const order = await findOrder(db, user.businessId, c.req.param('id'));
  if (!order) return c.json({ error: 'not_found' }, 404);
  if (!order.courierId) return c.json({ error: 'unassigned' }, 409);
  const thread = await resolveOrderThread(db, user.businessId, order.id);
  if (!thread) return c.json({ error: 'unassigned' }, 409);
  const now = Date.now();
  const message = await sendMessage(
    db,
    thread,
    { sender: 'dispatch', senderUserId: user.userId, body: body.data.body },
    now,
  );
  await recordEvent(db, order.id, 'chat', now, {
    courierId: order.courierId,
    detail: `dispatch: ${body.data.body}`.slice(0, 200),
  });
  await notify(
    c.env,
    user.businessId,
    {
      type: 'chat',
      courierId: order.courierId,
      orderId: order.id,
      message: message as unknown as Record<string, unknown>,
    },
    { channels: ['dispatch', 'courier'], courierId: order.courierId },
  );
  return c.json({ message }, 201);
});

orderRoutes.post('/:id/messages/read', async (c) => {
  const { businessId } = c.get('user');
  const db = getDb(c.env);
  const order = await findOrder(db, businessId, c.req.param('id'));
  if (!order) return c.json({ error: 'not_found' }, 404);
  if (!order.courierId) return c.json({ marked: 0 });
  const thread = { businessId, courierId: order.courierId, orderId: order.id };
  const marked = await markRead(db, thread, 'dispatch', Date.now());
  return c.json({ marked });
});
