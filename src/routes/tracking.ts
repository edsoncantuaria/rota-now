import { Hono } from 'hono';
import { database, getDb } from '../db/client';
import { routePoints } from '../domain/routing';
import type { AppBindings } from '../env';
import { sha256Hex } from '../lib/crypto';
import { authMax } from '../auth/service';
import { allow } from '../lib/rate-limit';
import { codeWasUsed } from '../services/courier-audit';
import { ENROLL_LIMIT } from '../services/couriers';
import { clientIp } from './http';
import { openSocket } from '../live/notify';
import { findOrderByPublicToken, pushTrackingOrder, trackingSnapshot } from '../services/tracking';

export const trackingRoutes = new Hono<AppBindings>();

trackingRoutes.get('/:publicToken', async (c) => {
  const db = getDb(c.env);
  const order = await findOrderByPublicToken(db, c.req.param('publicToken'));
  if (!order) return c.json({ error: 'not_found' }, 404);
  const snapshot = await trackingSnapshot(db, order, Date.now());
  return c.json(snapshot, 200, { 'cache-control': 'no-store' });
});

/** Street path still ahead of the order: courier, pickup (when pending) and destination. */
trackingRoutes.get('/:publicToken/route', async (c) => {
  const db = getDb(c.env);
  const order = await findOrderByPublicToken(db, c.req.param('publicToken'));
  if (!order) return c.json({ error: 'not_found' }, 404);
  const snapshot = await trackingSnapshot(db, order, Date.now());
  const collected = ['picked_up', 'en_route_dropoff', 'arrived'].includes(snapshot.status);
  const closed = ['delivered', 'failed', 'canceled'].includes(snapshot.status);
  // Before the driver is on this leg there is no route to show.
  const points =
    closed || !snapshot.liveTracking
      ? []
      : [
          ...(snapshot.position ? [snapshot.position] : []),
          ...(!collected && snapshot.pickup ? [snapshot.pickup] : []),
          snapshot.destination,
        ];
  if (points.length < 2) return c.json({ route: null }, 200, { 'cache-control': 'no-store' });
  const route = await routePoints(c.env, points, { vehicle: snapshot.courier?.vehicle ?? 'moto' });
  return c.json(
    { route: { geometry: route.geometry, distanceM: route.distanceM, durationS: route.durationS } },
    200,
    { 'cache-control': 'no-store' },
  );
});

trackingRoutes.get('/:publicToken/live', async (c) => {
  if (c.req.header('upgrade') !== 'websocket') return c.json({ error: 'websocket_required' }, 426);
  const db = getDb(c.env);
  const order = await findOrderByPublicToken(db, c.req.param('publicToken'));
  if (!order) return c.json({ error: 'not_found' }, 404);
  const response = await openSocket(c.env, order.businessId, c.req.raw, {
    channel: 'tracking',
    orderId: order.id,
  });
  await pushTrackingOrder(db, c.env, order.id, Date.now());
  return response;
});

export const pairPublicRoutes = new Hono<AppBindings>();

interface PairingRow {
  id: string;
  name: string;
  state: string;
  invite_expires_at: number | null;
  business_name: string;
}

pairPublicRoutes.get('/:code', async (c) => {
  const code = c.req.param('code').trim().toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(code)) return c.json({ error: 'invalid_pairing' }, 404);
  // Lookups have their own budget, as large as activation: codes must not be guessable.
  const limit = { ...ENROLL_LIMIT, max: Math.max(ENROLL_LIMIT.max, authMax(c.env)) };
  if (!(await allow(getDb(c.env), { key: `pair:${clientIp(c)}`, ...limit }, Date.now())))
    return c.json({ error: 'too_many_attempts' }, 429);
  const hash = await sha256Hex(code);
  const row = await database(c.env)
    .prepare(
      `select c.id, c.name, c.state, c.invite_expires_at, b.name as business_name
       from couriers c inner join businesses b on b.id = c.business_id
      where c.invite_hash = ?`,
    )
    .bind(hash)
    .first<PairingRow>();
  if (!row || row.state === 'removed' || row.state === 'suspended') {
    const used = await codeWasUsed(getDb(c.env), hash);
    return c.json({ error: used ? 'used_pairing' : 'invalid_pairing' }, 404);
  }
  if ((row.invite_expires_at ?? 0) < Date.now()) return c.json({ error: 'expired_pairing' }, 404);
  return c.json({
    valid: true,
    business: row.business_name,
    courierName: row.name,
    expiresAt: row.invite_expires_at,
  });
});
