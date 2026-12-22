import { Hono } from 'hono';
import { assignInput, historyQuery, orderInput } from '../domain/validation';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { notify } from '../live/notify';
import { historyCsv, historyFor } from '../services/history';
import { loadContext, toCourierDto, toOrderDetail, toOrderDto } from '../services/order-dto';
import { paymentSummary } from './payments';
import {
  assignOrder,
  cancelOrder,
  candidatesFor,
  createOrder,
  findOrder,
  listOrders,
} from '../services/orders';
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
  const db = getDb(c.env.DB);
  const now = Date.now();
  const [rows, ctx] = await Promise.all([listOrders(db, businessId), loadContext(db, businessId)]);
  return c.json({
    now,
    orders: rows.map((o) => toOrderDto(o, ctx, now)),
    couriers: [...ctx.couriers.values()].filter((x) => x.state !== 'removed').map(toCourierDto),
    stores: [...ctx.stores.values()].map(({ id, name, lat, lng }) => ({ id, name, lat, lng })),
    payments: paymentSummary(c.env),
  });
});

orderRoutes.post('/', async (c) => {
  const { businessId } = c.get('user');
  const body = await readBody(c, orderInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env.DB);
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
  return c.json({ items: await historyFor(getDb(c.env.DB), businessId, parsed.data, Date.now()) });
});

orderRoutes.get('/history.csv', async (c) => {
  const { businessId } = c.get('user');
  const parsed = historyQuery.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: 'invalid_data' }, 400);
  const csv = historyCsv(await historyFor(getDb(c.env.DB), businessId, parsed.data, Date.now()));
  return c.body(csv, 200, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': 'attachment; filename="rodek-history.csv"',
  });
});

orderRoutes.get('/:id', async (c) => {
  const { businessId } = c.get('user');
  const db = getDb(c.env.DB);
  const order = await findOrder(db, businessId, c.req.param('id'));
  if (!order) return c.json({ error: 'not_found' }, 404);
  return c.json({
    order: await toOrderDetail(db, order, await loadContext(db, businessId), Date.now()),
  });
});

orderRoutes.get('/:id/candidates', async (c) => {
  const { businessId } = c.get('user');
  const db = getDb(c.env.DB);
  const order = await findOrder(db, businessId, c.req.param('id'));
  if (!order) return c.json({ error: 'not_found' }, 404);
  return c.json({ candidates: await candidatesFor(db, businessId, order, Date.now()) });
});

orderRoutes.post('/:id/assign', async (c) => {
  const { businessId } = c.get('user');
  const body = await readBody(c, assignInput);
  if ('response' in body) return body.response;
  const id = c.req.param('id');
  const result = await assignOrder(getDb(c.env.DB), businessId, id, body.data, Date.now());
  if (result !== 'ok') return c.json({ error: result }, ASSIGN_STATUS[result]);
  await notify(c.env, businessId, { type: 'order', orderId: id });
  return c.json({ ok: true });
});

orderRoutes.post('/:id/cancel', async (c) => {
  const { businessId } = c.get('user');
  const id = c.req.param('id');
  const result = await cancelOrder(getDb(c.env.DB), businessId, id, Date.now());
  if (result !== 'ok') return c.json({ error: result }, result === 'not_found' ? 404 : 409);
  await notify(c.env, businessId, { type: 'order', orderId: id });
  return c.json({ ok: true });
});
