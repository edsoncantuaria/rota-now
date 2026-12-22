import { Hono } from 'hono';
import { requireCourier } from '../auth/courier';
import { authMax } from '../auth/service';
import {
  deliverInput,
  enrollInput,
  issueInput,
  positionsInput,
  sharingInput,
} from '../domain/validation';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { notify } from '../live/notify';
import { allow } from '../lib/rate-limit';
import { deliver, courierHome, pickUp, reportIssue, setSharing } from '../services/courier-flow';
import { ENROLL_LIMIT, enrollCourier, leave } from '../services/couriers';
import { courierView } from '../services/courier-view';
import { POSITION_LIMIT, ingestPositions } from '../services/positions';
import { clientIp, readBody } from './http';

export const courierAppRoutes = new Hono<AppBindings>();

/** Enrolment is the only unauthenticated courier route: invite + explicit consent in, device token out. */
courierAppRoutes.post('/enroll', async (c) => {
  const body = await readBody(c, enrollInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env.DB);
  const now = Date.now();
  if (
    !(await allow(
      db,
      {
        key: `enroll:${clientIp(c)}`,
        ...ENROLL_LIMIT,
        max: Math.max(ENROLL_LIMIT.max, authMax(c.env)),
      },
      now,
    ))
  )
    return c.json({ error: 'too_many_attempts' }, 429);
  const result = await enrollCourier(db, body.data, now);
  if ('error' in result) return c.json({ error: result.error }, 400);
  await notify(c.env, result.businessId, { type: 'courier', courierId: result.courierId });
  return c.json({ token: result.token }, 201);
});

courierAppRoutes.use('*', requireCourier);

courierAppRoutes.get('/me', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const view = await courierView(getDb(c.env.DB), courierId, businessId, Date.now());
  return view ? c.json(view) : c.json({ error: 'not_found' }, 404);
});

courierAppRoutes.post('/positions', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const body = await readBody(c, positionsInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env.DB);
  const now = Date.now();
  const home = await courierHome(db, courierId, now);
  if (!home?.courier.sharing) return c.json({ error: 'sharing_paused' }, 409);
  if (!(await allow(db, { key: `positions:${courierId}`, ...POSITION_LIMIT }, now)))
    return c.json({ error: 'too_many_requests' }, 429);
  const result = await ingestPositions(db, courierId, body.data.points, body.data.battery, now);
  if (result.last) {
    await notify(c.env, businessId, {
      type: 'position',
      orderIds: result.orderIds,
      courierId,
      lat: result.last.lat,
      lng: result.last.lng,
      at: result.last.at,
      battery: body.data.battery ?? null,
    });
  }
  return c.json({
    accepted: result.accepted,
    duplicates: result.duplicates,
    ignored: result.ignored,
  });
});

courierAppRoutes.post('/sharing', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const body = await readBody(c, sharingInput);
  if ('response' in body) return body.response;
  await setSharing(getDb(c.env.DB), courierId, body.data.sharing, Date.now());
  await notify(c.env, businessId, { type: 'courier', courierId });
  return c.json({ ok: true });
});

courierAppRoutes.post('/leave', async (c) => {
  const { courierId, businessId } = c.get('courier');
  await leave(getDb(c.env.DB), courierId);
  await notify(c.env, businessId, { type: 'courier', courierId });
  return c.json({ ok: true });
});

const STATUS = { not_found: 404, invalid_state: 409 } as const;

courierAppRoutes.post('/orders/:id/pickup', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const id = c.req.param('id');
  const result = await pickUp(getDb(c.env.DB), courierId, id, Date.now());
  if (result !== 'ok') return c.json({ error: result }, STATUS[result]);
  await notify(c.env, businessId, { type: 'order', orderId: id });
  return c.json({ ok: true });
});

courierAppRoutes.post('/orders/:id/deliver', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const body = await readBody(c, deliverInput);
  if ('response' in body) return body.response;
  const id = c.req.param('id');
  const result = await deliver(getDb(c.env.DB), courierId, id, body.data, Date.now());
  await notify(c.env, businessId, { type: 'order', orderId: id });
  if (result.ok) return c.json({ ok: true });
  if (result.error === 'wrong_code')
    return c.json({ error: 'wrong_code', attemptsLeft: result.attemptsLeft }, 422);
  return c.json({ error: result.error }, result.error === 'locked' ? 423 : STATUS[result.error]);
});

courierAppRoutes.post('/orders/:id/issue', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const body = await readBody(c, issueInput);
  if ('response' in body) return body.response;
  const id = c.req.param('id');
  const result = await reportIssue(getDb(c.env.DB), courierId, id, body.data, Date.now());
  if (result !== 'ok') return c.json({ error: result }, STATUS[result]);
  await notify(c.env, businessId, { type: 'order', orderId: id });
  return c.json({ ok: true });
});
