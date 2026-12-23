import { Hono } from 'hono';
import { capacityInput, chatInput, courierInput } from '../domain/validation';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { notify } from '../live/notify';
import { startOfLocalDay } from '../lib/time';
import { PHOTO_MAX_BYTES, base64ToBytes, bytesToBase64, sniffPhoto } from '../lib/photo';
import {
  chatContent,
  courierExists,
  listMessages,
  markRead,
  sendMessage,
  unreadCount,
} from '../services/chat';
import {
  courierPhoto,
  createCourier,
  issuePairing,
  reissueInvite,
  removeCourier,
  removeCourierPhoto,
  revokePairing,
  setCapacity,
  setCourierPhoto,
} from '../services/couriers';
import { changeAccess, type AccessChange } from '../services/courier-access';
import { courierHistory } from '../services/courier-audit';
import { courierReplay } from '../services/planning';
import { loadContext, toCourierDto } from '../services/order-dto';
import { pointsTodayByCourier } from '../services/positions';
import { readBody } from './http';

export const courierRoutes = new Hono<AppBindings>();

courierRoutes.get('/', async (c) => {
  const { businessId } = c.get('user');
  const db = getDb(c.env);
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
    couriers: list.map((x) => ({
      ...toCourierDto(x, ctx.gpsFlags, ctx.onRoute, ctx.cargo),
      pointsToday: points.get(x.id) ?? 0,
    })),
  });
});

courierRoutes.post('/', async (c) => {
  const { businessId } = c.get('user');
  const body = await readBody(c, courierInput);
  if ('response' in body) return body.response;
  const created = await createCourier(
    getDb(c.env),
    businessId,
    body.data,
    Date.now(),
    c.get('user'),
  );
  await notify(c.env, businessId, { type: 'courier', courierId: created.id });
  return c.json({ id: created.id, invite: created.invite }, 201);
});

courierRoutes.patch('/:id', async (c) => {
  const { businessId } = c.get('user');
  const body = await readBody(c, capacityInput);
  if ('response' in body) return body.response;
  const id = c.req.param('id');
  if (!(await setCapacity(getDb(c.env), businessId, id, body.data)))
    return c.json({ error: 'not_found' }, 404);
  await notify(c.env, businessId, { type: 'courier', courierId: id });
  return c.json({ ok: true });
});

courierRoutes.post('/:id/invite', async (c) => {
  const { businessId } = c.get('user');
  const id = c.req.param('id');
  const invite = await reissueInvite(getDb(c.env), businessId, id, Date.now(), c.get('user'));
  if (!invite) return c.json({ error: 'not_found' }, 404);
  if (invite === 'suspended') return c.json({ error: 'suspended' }, 409);
  await notify(c.env, businessId, { type: 'courier', courierId: c.req.param('id') });
  return c.json({ invite });
});

courierRoutes.delete('/:id', async (c) => {
  const { businessId } = c.get('user');
  const id = c.req.param('id');
  const released = await removeCourier(getDb(c.env), businessId, id, Date.now(), c.get('user'));
  if (!released) return c.json({ error: 'not_found' }, 404);
  await notify(c.env, businessId, { type: 'courier', courierId: id });
  for (const orderId of released) await notify(c.env, businessId, { type: 'order', orderId });
  return c.json({ ok: true, released: released.length });
});

courierRoutes.post('/:id/pairing', async (c) => {
  const { businessId } = c.get('user');
  const pairing = await issuePairing(
    getDb(c.env),
    businessId,
    c.req.param('id'),
    c.env.APP_URL,
    Date.now(),
    c.get('user'),
  );
  if (!pairing) return c.json({ error: 'not_found' }, 404);
  if (pairing === 'suspended') return c.json({ error: 'suspended' }, 409);
  await notify(c.env, businessId, { type: 'courier', courierId: c.req.param('id') });
  return c.json(pairing);
});

courierRoutes.delete('/:id/pairing', async (c) => {
  const { businessId } = c.get('user');
  const id = c.req.param('id');
  const user = c.get('user');
  const revoked = await revokePairing(getDb(c.env), businessId, id, Date.now(), user);
  if (!revoked) return c.json({ error: 'not_found' }, 404);
  return c.json({ ok: true });
});

courierRoutes.get('/:id/messages', async (c) => {
  const { businessId } = c.get('user');
  const db = getDb(c.env);
  const id = c.req.param('id');
  if (!(await courierExists(db, businessId, id))) return c.json({ error: 'not_found' }, 404);
  const thread = { businessId, courierId: id, orderId: null };
  const now = Date.now();
  return c.json({
    messages: await listMessages(db, thread, now),
    unread: await unreadCount(db, thread, 'dispatch', now),
  });
});

courierRoutes.post('/:id/messages', async (c) => {
  const user = c.get('user');
  const body = await readBody(c, chatInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env);
  const id = c.req.param('id');
  if (!(await courierExists(db, user.businessId, id))) return c.json({ error: 'not_found' }, 404);
  const content = chatContent(body.data);
  if ('error' in content) return c.json(content, content.error === 'audio_too_large' ? 413 : 415);
  const message = await sendMessage(
    db,
    { businessId: user.businessId, courierId: id, orderId: null },
    { sender: 'dispatch', senderUserId: user.userId, content },
    Date.now(),
  );
  await notify(
    c.env,
    user.businessId,
    {
      type: 'chat',
      courierId: id,
      orderId: null,
      message: message as unknown as Record<string, unknown>,
    },
    { channels: ['dispatch', 'courier'], courierId: id },
  );
  return c.json({ message }, 201);
});

courierRoutes.post('/:id/messages/read', async (c) => {
  const { businessId } = c.get('user');
  const db = getDb(c.env);
  const id = c.req.param('id');
  if (!(await courierExists(db, businessId, id))) return c.json({ error: 'not_found' }, 404);
  const marked = await markRead(
    db,
    { businessId, courierId: id, orderId: null },
    'dispatch',
    Date.now(),
  );
  return c.json({ marked });
});

courierRoutes.get('/:id/replay', async (c) => {
  const { businessId } = c.get('user');
  const planId = c.req.query('planId');
  const replay = await courierReplay(
    getDb(c.env),
    businessId,
    c.req.param('id'),
    planId || undefined,
    Date.now(),
  );
  if (!replay) return c.json({ error: 'not_found' }, 404);
  return c.json(replay);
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
    getDb(c.env),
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
  if (!(await removeCourierPhoto(getDb(c.env), businessId, id)))
    return c.json({ error: 'not_found' }, 404);
  await notify(c.env, businessId, { type: 'courier', courierId: id });
  return c.json({ ok: true });
});

courierRoutes.get('/:id/photo', async (c) => {
  const { businessId } = c.get('user');
  const photo = await courierPhoto(getDb(c.env), businessId, c.req.param('id'));
  if (!photo) return c.json({ error: 'not_found' }, 404);
  return new Response(base64ToBytes(photo.data), {
    headers: {
      'content-type': photo.type,
      'cache-control': 'private, max-age=86400',
      'x-content-type-options': 'nosniff',
    },
  });
});

/** Credentialing board: every driver of this company with its phone and last access. */
courierRoutes.get('/access', async (c) => {
  const { businessId } = c.get('user');
  const ctx = await loadContext(getDb(c.env), businessId);
  const list = [...ctx.couriers.values()]
    .filter((x) => x.state !== 'removed')
    .map((x) => ({
      id: x.id,
      name: x.name,
      phone: x.phone,
      vehicle: x.vehicle,
      state: x.state,
      deviceName: x.deviceName,
      lastAccessAt: x.lastAccessAt,
      codeExpiresAt: x.inviteExpiresAt,
    }));
  return c.json({ couriers: list });
});

courierRoutes.get('/:id/history', async (c) => {
  const { businessId } = c.get('user');
  const db = getDb(c.env);
  const id = c.req.param('id');
  if (!(await courierExists(db, businessId, id))) return c.json({ error: 'not_found' }, 404);
  return c.json({ history: await courierHistory(db, businessId, id) });
});

const ACCESS_CHANGES: AccessChange[] = ['approve', 'suspend', 'reactivate', 'revoke'];

for (const change of ACCESS_CHANGES) {
  courierRoutes.post(`/:id/${change}`, async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const db = getDb(c.env);
    const result = await changeAccess(db, user.businessId, id, change, user, Date.now());
    if ('error' in result)
      return c.json({ error: result.error }, result.error === 'not_found' ? 404 : 409);
    await notify(c.env, user.businessId, { type: 'courier', courierId: id });
    // The driver's socket is told too, and closed by the hub when access ends.
    await notify(
      c.env,
      user.businessId,
      { type: 'credential', courierId: id, state: result.state },
      { channels: ['courier'], courierId: id },
    );
    for (const orderId of result.released)
      await notify(c.env, user.businessId, { type: 'order', orderId });
    return c.json({ state: result.state, released: result.released.length });
  });
}
