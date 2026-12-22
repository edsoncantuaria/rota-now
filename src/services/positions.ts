import { and, eq, gte, inArray, isNotNull, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { positionsInput } from '../domain/validation';
import type { AppDb } from '../db/client';
import { couriers, orders, positions } from '../db/schema';
import { HOUR, MINUTE } from '../lib/time';

export const POSITION_LIMIT = { max: 60, windowMs: MINUTE };
/** Device clocks drift: points up to this far in the future are still taken. */
const CLOCK_SKEW = 2 * MINUTE;
/** A late flush may still carry points of an order delivered in the last hours. */
const FLUSH_WINDOW = 6 * HOUR;
/** D1 allows ~100 bound parameters per statement; a row has 7. */
const ROWS_PER_INSERT = 12;

export interface IngestResult {
  accepted: number;
  duplicates: number;
  ignored: number;
  orderIds: string[];
  last: { lat: number; lng: number; at: number } | null;
}

type Point = z.infer<typeof positionsInput>['points'][number];

/**
 * Stores the points that fall inside an order's tracking window (pickup → delivery).
 * Anything outside it is dropped: no pickup, no tracking. Re-sent points (same id) are no-ops.
 */
export async function ingestPositions(
  db: AppDb,
  courierId: string,
  points: readonly Point[],
  battery: number | undefined,
  now: number,
): Promise<IngestResult> {
  const windows = await db
    .select({ id: orders.id, from: orders.pickedUpAt, to: orders.deliveredAt })
    .from(orders)
    .where(
      and(
        eq(orders.courierId, courierId),
        isNotNull(orders.pickedUpAt),
        or(eq(orders.status, 'picked_up'), gte(orders.deliveredAt, now - FLUSH_WINDOW)),
      ),
    )
    .all();
  const placed: { point: Point; orderId: string }[] = [];
  for (const point of points) {
    const hit = windows.find(
      (w) => w.from !== null && point.at >= w.from && point.at <= (w.to ?? now + CLOCK_SKEW),
    );
    if (hit && point.at <= now + CLOCK_SKEW) placed.push({ point, orderId: hit.id });
  }
  let accepted = 0;
  const touched = new Set<string>();
  for (let i = 0; i < placed.length; i += ROWS_PER_INSERT) {
    const chunk = placed.slice(i, i + ROWS_PER_INSERT);
    const stored = await db
      .insert(positions)
      .values(
        chunk.map(({ point, orderId }) => ({
          courierId,
          pointId: point.id,
          orderId,
          lat: point.lat,
          lng: point.lng,
          accuracy: point.accuracy ?? null,
          at: point.at,
          receivedAt: now,
        })),
      )
      .onConflictDoNothing()
      .returning({ pointId: positions.pointId, orderId: positions.orderId })
      .all();
    accepted += stored.length;
    stored.forEach((s) => touched.add(s.orderId));
  }
  const newest = placed.reduce<Point | null>(
    (best, { point }) => (!best || point.at > best.at ? point : best),
    null,
  );
  await touchCourier(db, courierId, newest, battery, now);
  return {
    accepted,
    duplicates: placed.length - accepted,
    ignored: points.length - placed.length,
    orderIds: [...touched],
    last: newest ? { lat: newest.lat, lng: newest.lng, at: newest.at } : null,
  };
}

async function touchCourier(
  db: AppDb,
  courierId: string,
  newest: Point | null,
  battery: number | undefined,
  now: number,
): Promise<void> {
  const set: Partial<typeof couriers.$inferInsert> = {};
  if (battery !== undefined) set.battery = battery;
  if (newest)
    Object.assign(set, { lastLat: newest.lat, lastLng: newest.lng, lastSeenAt: newest.at });
  if (Object.keys(set).length === 0) return;
  // Only move the "last seen" forward: a late flush must not rewind the pin.
  await db
    .update(couriers)
    .set(set)
    .where(
      and(
        eq(couriers.id, courierId),
        or(
          sql`${couriers.lastSeenAt} is null`,
          sql`${couriers.lastSeenAt} <= ${newest?.at ?? now}`,
        ),
      ),
    );
}

export async function pointsTodayByCourier(
  db: AppDb,
  courierIds: string[],
  dayStart: number,
): Promise<Map<string, number>> {
  if (courierIds.length === 0) return new Map();
  const rows = await db
    .select({ id: positions.courierId, n: sql<number>`count(*)` })
    .from(positions)
    .where(and(inArray(positions.courierId, courierIds), gte(positions.at, dayStart)))
    .groupBy(positions.courierId)
    .all();
  return new Map(rows.map((r) => [r.id, r.n]));
}
