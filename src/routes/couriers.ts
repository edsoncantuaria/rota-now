import { Hono } from 'hono';
import { courierInput } from '../domain/validation';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { notify } from '../live/notify';
import { startOfLocalDay } from '../lib/time';
import { PHOTO_MAX_BYTES, base64ToBytes, bytesToBase64, sniffPhoto } from '../lib/photo';
import {
  courierPhoto,
  createCourier,
  reissueInvite,
  removeCourier,
  removeCourierPhoto,
  setCourierPhoto,
} from '../services/couriers';
import { loadContext, toCourierDto } from '../services/order-dto';
import { pointsTodayByCourier } from '../services/positions';
import { readBody } from './http';

export const courierRoutes = new Hono<AppBindings>();

courierRoutes.get('/', async (c) => {
  const { businessId } = c.get('user');
  const db = getDb(c.env.DB);
  const now = Date.now();
  const ctx = await loadContext(db, businessId);
  const list = [...ctx.couriers.values()].filter((x) => x.state !== 'removed');
  const points = await pointsTodayByCourier(
    db,
    list.map((x) => x.id),
    startOfLocalDay(now),
  );
  return c.json({
    now,
    couriers: list.map((x) => ({ ...toCourierDto(x), pointsToday: points.get(x.id) ?? 0 })),
  });
});

courierRoutes.post('/', async (c) => {
  const { businessId } = c.get('user');
  const body = await readBody(c, courierInput);
  if ('response' in body) return body.response;
  const created = await createCourier(getDb(c.env.DB), businessId, body.data, Date.now());
  await notify(c.env, businessId, { type: 'courier', courierId: created.id });
  return c.json({ id: created.id, invite: created.invite }, 201);
});

courierRoutes.post('/:id/invite', async (c) => {
  const { businessId } = c.get('user');
  const invite = await reissueInvite(getDb(c.env.DB), businessId, c.req.param('id'), Date.now());
  if (!invite) return c.json({ error: 'not_found' }, 404);
  await notify(c.env, businessId, { type: 'courier', courierId: c.req.param('id') });
  return c.json({ invite });
});

courierRoutes.delete('/:id', async (c) => {
  const { businessId } = c.get('user');
  const id = c.req.param('id');
  const released = await removeCourier(getDb(c.env.DB), businessId, id, Date.now());
  if (!released) return c.json({ error: 'not_found' }, 404);
  await notify(c.env, businessId, { type: 'courier', courierId: id });
  for (const orderId of released) await notify(c.env, businessId, { type: 'order', orderId });
  return c.json({ ok: true, released: released.length });
});

/** Photo upload: raw bytes in the body; the type comes from the magic bytes, not the header. */
courierRoutes.put('/:id/photo', async (c) => {
  const { businessId } = c.get('user');
  const id = c.req.param('id');
  const declared = Number(c.req.header('content-length') ?? 0);
  if (declared > PHOTO_MAX_BYTES) return c.json({ error: 'photo_too_large' }, 413);
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (bytes.length > PHOTO_MAX_BYTES) return c.json({ error: 'photo_too_large' }, 413);
  const type = sniffPhoto(bytes);
  if (!type) return c.json({ error: 'photo_invalid' }, 415);
  const now = Date.now();
  const saved = await setCourierPhoto(
    getDb(c.env.DB),
    businessId,
    id,
    { data: bytesToBase64(bytes), type },
    now,
  );
  if (!saved) return c.json({ error: 'not_found' }, 404);
  await notify(c.env, businessId, { type: 'courier', courierId: id });
  return c.json({ photoUrl: `/api/couriers/${id}/photo?v=${now}` });
});

courierRoutes.delete('/:id/photo', async (c) => {
  const { businessId } = c.get('user');
  const id = c.req.param('id');
  if (!(await removeCourierPhoto(getDb(c.env.DB), businessId, id)))
    return c.json({ error: 'not_found' }, 404);
  await notify(c.env, businessId, { type: 'courier', courierId: id });
  return c.json({ ok: true });
});

courierRoutes.get('/:id/photo', async (c) => {
  const { businessId } = c.get('user');
  const photo = await courierPhoto(getDb(c.env.DB), businessId, c.req.param('id'));
  if (!photo) return c.json({ error: 'not_found' }, 404);
  return new Response(base64ToBytes(photo.data), {
    headers: {
      'content-type': photo.type,
      'cache-control': 'private, max-age=86400',
      'x-content-type-options': 'nosniff',
    },
  });
});
