import { and, eq, gte, inArray, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { CODE_ATTEMPTS, canDo, type StoredStatus } from '../domain/orders';
import { routeLengthM, type LatLng } from '../domain/geo';
import type { deliverInput, issueInput } from '../domain/validation';
import type { AppDb } from '../db/client';
import { couriers, orders, positions, stores } from '../db/schema';
import { startOfLocalDay } from '../lib/time';
import { codeHash, recordEvent } from './orders';
import { routeOf } from './order-dto';

type OrderRow = typeof orders.$inferSelect;

async function ownOrder(
  db: AppDb,
  courierId: string,
  orderId: string,
): Promise<OrderRow | undefined> {
  return db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.courierId, courierId)))
    .get();
}

export async function pickUp(
  db: AppDb,
  courierId: string,
  orderId: string,
  now: number,
): Promise<'ok' | 'not_found' | 'invalid_state'> {
  const order = await ownOrder(db, courierId, orderId);
  if (!order) return 'not_found';
  if (!canDo('pickup', order.status as StoredStatus)) return 'invalid_state';
  const moved = await db
    .update(orders)
    .set({ status: 'picked_up', pickedUpAt: now })
    .where(
      and(eq(orders.id, orderId), eq(orders.status, 'assigned'), eq(orders.courierId, courierId)),
    )
    .returning({ id: orders.id })
    .get();
  if (!moved) return 'invalid_state';
  await recordEvent(db, orderId, 'picked_up', now, { courierId });
  return 'ok';
}

export type DeliverResult =
  | { ok: true }
  | { ok: false; error: 'not_found' | 'invalid_state' | 'locked' }
  | { ok: false; error: 'wrong_code'; attemptsLeft: number };

async function trailLength(db: AppDb, order: OrderRow, route: LatLng[]): Promise<number> {
  const trail = await db
    .select({ lat: positions.lat, lng: positions.lng })
    .from(positions)
    .where(eq(positions.orderId, order.id))
    .orderBy(positions.at)
    .all();
  return Math.round(routeLengthM(trail.length >= 2 ? trail : route));
}

/** The delivery closes only with the 4-digit code; three wrong tries lock the order for the dispatcher. */
export async function deliver(
  db: AppDb,
  courierId: string,
  orderId: string,
  input: z.infer<typeof deliverInput>,
  now: number,
): Promise<DeliverResult> {
  const order = await ownOrder(db, courierId, orderId);
  if (!order) return { ok: false, error: 'not_found' };
  if (!canDo('deliver', order.status as StoredStatus)) return { ok: false, error: 'invalid_state' };
  if (order.codeAttempts >= CODE_ATTEMPTS) return { ok: false, error: 'locked' };

  if ((await codeHash(order.id, input.code)) !== order.codeHash) {
    const row = await db
      .update(orders)
      .set({ codeAttempts: sql`${orders.codeAttempts} + 1` })
      .where(and(eq(orders.id, orderId), eq(orders.status, 'picked_up')))
      .returning({ attempts: orders.codeAttempts })
      .get();
    const attempts = row?.attempts ?? CODE_ATTEMPTS;
    if (attempts >= CODE_ATTEMPTS) {
      await recordEvent(db, orderId, 'locked', now, { courierId });
      return { ok: false, error: 'locked' };
    }
    return { ok: false, error: 'wrong_code', attemptsLeft: CODE_ATTEMPTS - attempts };
  }

  const store = await db.select().from(stores).where(eq(stores.id, order.storeId)).get();
  const distanceM = store ? await trailLength(db, order, routeOf(order, store)) : null;
  const closed = await db
    .update(orders)
    .set({ status: 'delivered', deliveredAt: now, receivedBy: input.receivedBy, distanceM })
    .where(
      and(
        eq(orders.id, orderId),
        eq(orders.status, 'picked_up'),
        sql`${orders.codeAttempts} < ${CODE_ATTEMPTS}`,
      ),
    )
    .returning({ id: orders.id })
    .get();
  if (!closed) return { ok: false, error: 'invalid_state' };
  await recordEvent(db, orderId, 'delivered', now, { courierId, detail: input.receivedBy });
  return { ok: true };
}

export async function reportIssue(
  db: AppDb,
  courierId: string,
  orderId: string,
  input: z.infer<typeof issueInput>,
  now: number,
): Promise<'ok' | 'not_found' | 'invalid_state'> {
  const order = await ownOrder(db, courierId, orderId);
  if (!order) return 'not_found';
  if (!canDo('report', order.status as StoredStatus)) return 'invalid_state';
  await recordEvent(db, orderId, 'issue', now, { courierId, detail: input.kind });
  return 'ok';
}

export async function setSharing(
  db: AppDb,
  courierId: string,
  sharing: boolean,
  now: number,
): Promise<void> {
  await db
    .update(couriers)
    .set({ sharing, sharingChangedAt: now })
    .where(eq(couriers.id, courierId));
}

/** What the app shows: the courier, the order in hand (one at a time) and today's numbers. */
export async function courierHome(db: AppDb, courierId: string, now: number) {
  const courier = await db.select().from(couriers).where(eq(couriers.id, courierId)).get();
  if (!courier) return null;
  const active = await db
    .select()
    .from(orders)
    .where(and(eq(orders.courierId, courierId), inArray(orders.status, ['assigned', 'picked_up'])))
    .orderBy(orders.assignedAt)
    .all();
  const today = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.courierId, courierId),
        eq(orders.status, 'delivered'),
        gte(orders.deliveredAt, startOfLocalDay(now)),
      ),
    )
    .all();
  const minutes = today.map((o) => ((o.deliveredAt ?? 0) - (o.assignedAt ?? o.createdAt)) / 60_000);
  return {
    courier,
    active,
    stats: {
      deliveries: today.length,
      avgMinutes: today.length
        ? Math.round(minutes.reduce((a, b) => a + b, 0) / today.length)
        : null,
      distanceM: today.reduce((sum, o) => sum + (o.distanceM ?? 0), 0),
    },
  };
}
