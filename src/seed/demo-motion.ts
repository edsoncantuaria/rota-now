/* The demo has no phones: its drivers are moved along their delivery when the board is read. */
import { and, eq, inArray } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { couriers, orders, stores } from '../db/schema';
import { bearingDeg, planRoute, routeLengthM, type LatLng } from '../domain/geo';
import type { Vehicle } from '../domain/orders';

/** Plausible urban cruising speed per vehicle, in metres per second. */
export const DEMO_SPEED_MPS: Record<Vehicle, number> = {
  moto: 10.5,
  car: 9,
  van: 8,
  truck: 6.5,
  bike: 4.5,
};
const MOVING = ['en_route_pickup', 'picked_up', 'en_route_dropoff'];
const MIN_INTERVAL_MS = 5_000;

/** Where a driver going back and forth over the route is at `now`, and which way it faces. */
export function pointOnShuttle(
  route: readonly LatLng[],
  speedMps: number,
  now: number,
): { at: LatLng; heading: number } {
  const total = routeLengthM(route);
  const travelled = total === 0 ? 0 : ((now / 1000) * speedMps) % (2 * total);
  const back = travelled > total;
  const way = back ? [...route].reverse() : route;
  let left = back ? travelled - total : travelled;
  for (let i = 1; i < way.length; i += 1) {
    const a = way[i - 1] as LatLng;
    const b = way[i] as LatLng;
    const length = routeLengthM([a, b]);
    if (left <= length || i === way.length - 1) {
      const f = length === 0 ? 0 : Math.min(1, left / length);
      return {
        at: { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f },
        heading: bearingDeg(a, b),
      };
    }
    left -= length;
  }
  return { at: way[0] as LatLng, heading: 0 };
}

/**
 * Drivers on the way move; drivers only assigned stand still and keep reporting; paused and
 * free drivers are left alone.
 */
export async function advanceDemo(db: AppDb, businessId: string, now: number): Promise<void> {
  const rows = await db
    .select({ courier: couriers, order: orders, store: stores })
    .from(orders)
    .innerJoin(couriers, eq(orders.courierId, couriers.id))
    .innerJoin(stores, eq(orders.storeId, stores.id))
    .where(
      and(eq(orders.businessId, businessId), inArray(orders.status, ['assigned', ...MOVING])),
    );
  const byCourier = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const known = byCourier.get(row.courier.id);
    if (!known || (!MOVING.includes(known.order.status) && MOVING.includes(row.order.status)))
      byCourier.set(row.courier.id, row);
  }
  for (const { courier, order, store } of byCourier.values()) {
    if (courier.state !== 'active' || !courier.sharing || courier.lastLat === null) continue;
    if (now - (courier.lastSeenAt ?? 0) < MIN_INTERVAL_MS) continue;
    const moving = MOVING.includes(order.status);
    const speed = moving ? DEMO_SPEED_MPS[courier.vehicle as Vehicle] : 0;
    const next = moving
      ? pointOnShuttle(
          planRoute(
            { lat: store.lat, lng: store.lng },
            { lat: order.destLat, lng: order.destLng },
          ),
          speed,
          now,
        )
      : null;
    await db
      .update(couriers)
      .set({
        ...(next
          ? { lastLat: next.at.lat, lastLng: next.at.lng, lastHeading: next.heading }
          : {}),
        lastSpeedMps: speed,
        lastSeenAt: now,
      })
      .where(eq(couriers.id, courier.id));
  }
}
