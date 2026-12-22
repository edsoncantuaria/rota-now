import { and, desc, eq, gte, inArray, isNotNull, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import {
  ACTIVE_STATUSES,
  SPEED_M_PER_MIN,
  type StoredStatus,
  type Vehicle,
} from '../domain/orders';
import { haversineM, type LatLng } from '../domain/geo';
import type { positionsInput } from '../domain/validation';
import type { AppDb } from '../db/client';
import {
  businesses,
  courierTrackPoints,
  couriers,
  orderEvents,
  orders,
  positions,
  stores,
} from '../db/schema';
import type { Env } from '../env';
import { HOUR, MINUTE } from '../lib/time';
import { notify } from '../live/notify';
import { shownSpeedKmh, type IpGeo } from '../domain/gps';
import { createAlert, evaluateOrderSla } from './alerts';
import { inspectFixes } from './gps';
import { recordEvent } from './orders';
import { pushTrackingOrder } from './tracking';

export const POSITION_LIMIT = { max: 60, windowMs: MINUTE };
/** Device clocks drift: points up to this far in the future are still taken. */
const CLOCK_SKEW = 2 * MINUTE;
/** A late flush may still carry points of an order delivered in the last hours. */
const FLUSH_WINDOW = 6 * HOUR;
/** D1 allows ~100 bound parameters per statement; a track row has 12. */
const ROWS_PER_INSERT = 8;

export interface IngestResult {
  accepted: number;
  duplicates: number;
  ignored: number;
  orderIds: string[];
  last: {
    lat: number;
    lng: number;
    at: number;
    speedKmh: number | null;
    heading: number | null;
  } | null;
}

type Point = z.infer<typeof positionsInput>['points'][number];

async function hasEvent(db: AppDb, orderId: string, type: string): Promise<boolean> {
  const row = await db
    .select({ id: orderEvents.id })
    .from(orderEvents)
    .where(and(eq(orderEvents.orderId, orderId), eq(orderEvents.type, type)))
    .get();
  return !!row;
}

/** Smoothed observed speed (m/s) from the courier's recent track; falls back to vehicle average. */
async function observedSpeedMps(db: AppDb, courierId: string, vehicle: Vehicle): Promise<number> {
  const rows = await db
    .select({ lat: courierTrackPoints.lat, lng: courierTrackPoints.lng, at: courierTrackPoints.at })
    .from(courierTrackPoints)
    .where(eq(courierTrackPoints.courierId, courierId))
    .orderBy(desc(courierTrackPoints.at))
    .limit(12)
    .all();
  const points = [...rows].reverse();
  let speed: number | null = null;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1] as (typeof points)[number];
    const b = points[i] as (typeof points)[number];
    const dtS = (b.at - a.at) / 1000;
    if (dtS < 1 || dtS > 5 * 60) continue;
    const meters = haversineM(a, b);
    const sample = meters / dtS;
    if (sample < 0.3 || sample > 30) continue;
    speed = speed === null ? sample : speed * 0.7 + sample * 0.3;
  }
  return speed ?? (SPEED_M_PER_MIN[vehicle] ?? SPEED_M_PER_MIN.moto) / 60;
}

function remainingMeters(status: StoredStatus, at: LatLng, store: LatLng, dest: LatLng): number {
  if (status === 'arrived') return 0;
  if (status === 'picked_up' || status === 'en_route_dropoff') return haversineM(at, dest) * 1.25;
  return (haversineM(at, store) + haversineM(store, dest)) * 1.25;
}

/**
 * Stores the points that fall inside an order's tracking window (pickup → delivery).
 * Anything outside it is dropped from the order trail: no pickup, no order tracking.
 * All valid points still feed the courier track used for replay, ETA and geofencing.
 */
export async function ingestPositions(
  db: AppDb,
  env: Env,
  courierId: string,
  businessId: string,
  points: readonly Point[],
  battery: number | undefined,
  now: number,
  ip: IpGeo | null = null,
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
  const validPoints = points.filter((point) => point.at <= now + CLOCK_SKEW);
  // Judged before the batch is stored, so the previous track point is the one before it.
  const { mocked } = await inspectFixes(
    { db, env, businessId, courierId, ip, now },
    validPoints.map((p) => ({ ...p, accuracyM: p.accuracyM ?? p.accuracy })),
    'position',
  );
  for (let i = 0; i < validPoints.length; i += ROWS_PER_INSERT) {
    const chunk = validPoints.slice(i, i + ROWS_PER_INSERT);
    await db
      .insert(courierTrackPoints)
      .values(
        chunk.map((point) => ({
          courierId,
          pointId: point.id,
          businessId,
          lat: point.lat,
          lng: point.lng,
          accuracy: point.accuracyM ?? point.accuracy ?? null,
          isMocked: point.isMocked === true,
          provider: point.provider ?? '',
          speedMps: point.speedMps ?? null,
          heading: point.heading ?? null,
          at: point.at,
          receivedAt: now,
        })),
      )
      .onConflictDoNothing();
  }
  const newest = validPoints.reduce<Point | null>(
    (best, point) => (!best || point.at > best.at ? point : best),
    null,
  );
  if (newest) await touchCourier(db, courierId, newest, battery, now);
  else if (battery !== undefined) await touchCourier(db, courierId, null, battery, now);

  if (newest && !mocked) {
    const business = await db
      .select({ radius: businesses.geofenceRadiusM })
      .from(businesses)
      .where(eq(businesses.id, businessId))
      .get();
    const radius = business?.radius ?? 80;
    const active = await db
      .select({ order: orders, store: stores })
      .from(orders)
      .innerJoin(stores, eq(stores.id, orders.storeId))
      .where(and(eq(orders.courierId, courierId), inArray(orders.status, ACTIVE_STATUSES)))
      .all();
    for (const row of active) {
      const order = row.order;
      const store = row.store;
      const status = order.status as StoredStatus;
      if (
        (status === 'assigned' || status === 'en_route_pickup') &&
        haversineM(newest, { lat: store.lat, lng: store.lng }) <= radius &&
        !(await hasEvent(db, order.id, 'arrived_pickup'))
      ) {
        await recordEvent(db, order.id, 'arrived_pickup', newest.at, { courierId });
        await notify(
          env,
          businessId,
          {
            type: 'geofence',
            orderId: order.id,
            courierId,
            kind: 'arrived_pickup',
            lat: newest.lat,
            lng: newest.lng,
            at: newest.at,
          },
          { channels: ['dispatch'] },
        );
        await notify(env, businessId, { type: 'order', orderId: order.id });
        await createAlert(
          db,
          env,
          businessId,
          {
            orderId: order.id,
            courierId,
            type: 'geofence',
            severity: 'info',
            message: `Entregador chegou ao ponto de coleta do pedido R-${order.number}`,
            data: { kind: 'arrived_pickup', lat: newest.lat, lng: newest.lng, radiusM: radius },
            dedupeKey: `geofence:arrived_pickup:${order.id}`,
          },
          now,
        );
      }
      if (
        (status === 'picked_up' || status === 'en_route_dropoff') &&
        haversineM(newest, { lat: order.destLat, lng: order.destLng }) <= radius &&
        !(await hasEvent(db, order.id, 'arrived_dropoff'))
      ) {
        const moved = await db
          .update(orders)
          .set({ status: 'arrived', arrivedAt: newest.at, version: sql`${orders.version} + 1` })
          .where(
            and(eq(orders.id, order.id), inArray(orders.status, ['picked_up', 'en_route_dropoff'])),
          )
          .returning({ id: orders.id })
          .get();
        if (moved) {
          await recordEvent(db, order.id, 'arrived_dropoff', newest.at, { courierId });
          await notify(
            env,
            businessId,
            {
              type: 'geofence',
              orderId: order.id,
              courierId,
              kind: 'arrived_dropoff',
              lat: newest.lat,
              lng: newest.lng,
              at: newest.at,
            },
            { channels: ['dispatch'] },
          );
          await notify(env, businessId, { type: 'order', orderId: order.id });
          await createAlert(
            db,
            env,
            businessId,
            {
              orderId: order.id,
              courierId,
              type: 'geofence',
              severity: 'info',
              message: `Entregador chegou ao destino do pedido R-${order.number}`,
              data: { kind: 'arrived_dropoff', lat: newest.lat, lng: newest.lng, radiusM: radius },
              dedupeKey: `geofence:arrived_dropoff:${order.id}`,
            },
            now,
          );
          await pushTrackingOrder(db, env, order.id, now);
        }
      }
    }
  }

  if (newest) {
    const courier = await db
      .select({ vehicle: couriers.vehicle })
      .from(couriers)
      .where(eq(couriers.id, courierId))
      .get();
    const speed = await observedSpeedMps(db, courierId, (courier?.vehicle ?? 'moto') as Vehicle);
    const fresh = await db
      .select({ order: orders, store: stores })
      .from(orders)
      .innerJoin(stores, eq(stores.id, orders.storeId))
      .where(and(eq(orders.courierId, courierId), inArray(orders.status, ACTIVE_STATUSES)))
      .all();
    const point = { lat: newest.lat, lng: newest.lng };
    for (const row of fresh) {
      const order = row.order;
      const store = row.store;
      const status = order.status as StoredStatus;
      const meters = remainingMeters(
        status,
        point,
        { lat: store.lat, lng: store.lng },
        { lat: order.destLat, lng: order.destLng },
      );
      const etaAt = now + Math.round((meters / Math.max(0.3, speed)) * 1000);
      await db.update(orders).set({ etaAt, etaUpdatedAt: now }).where(eq(orders.id, order.id));
      await evaluateOrderSla(db, env, order, etaAt, now);
      await pushTrackingOrder(db, env, order.id, now);
    }
  }
  return {
    accepted,
    duplicates: placed.length - accepted,
    ignored: points.length - placed.length,
    orderIds: [...touched],
    last: newest
      ? {
          lat: newest.lat,
          lng: newest.lng,
          at: newest.at,
          speedKmh: shownSpeedKmh(newest.speedMps),
          heading: newest.heading ?? null,
        }
      : null,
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
    Object.assign(set, {
      lastLat: newest.lat,
      lastLng: newest.lng,
      lastSeenAt: newest.at,
      lastSpeedMps: newest.speedMps ?? null,
      lastHeading: newest.heading ?? null,
    });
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
