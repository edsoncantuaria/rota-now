import { and, eq, inArray } from 'drizzle-orm';
import {
  ACTIVE_STATUSES,
  isActive,
  shownStatus,
  type StoredStatus,
  type Vehicle,
} from '../domain/orders';
import type { AppDb } from '../db/client';
import { couriers, orderEvents, orders, stores } from '../db/schema';
import type { Env } from '../env';
import { MINUTE } from '../lib/time';
import { notify } from '../live/notify';
import { arrivalWindow } from './arrival-window';

type OrderRow = typeof orders.$inferSelect;

const PUBLIC_EVENTS = new Set([
  'created',
  'assigned',
  'reassigned',
  'en_route_pickup',
  'arrived_pickup',
  'picked_up',
  'en_route_dropoff',
  'arrived_dropoff',
  'arrived',
  'delivered',
  'failed',
  'canceled',
  'rescheduled',
  'pod',
  'payment',
]);

export async function findOrderByPublicToken(
  db: AppDb,
  publicToken: string,
): Promise<OrderRow | null> {
  if (!publicToken || publicToken.length < 16) return null;
  const row = await db.select().from(orders).where(eq(orders.publicToken, publicToken)).get();
  return row ?? null;
}

export async function trackingSnapshot(db: AppDb, order: OrderRow, now: number) {
  const status = order.status as StoredStatus;
  const active = isActive(status);
  const courier = order.courierId
    ? await db.select().from(couriers).where(eq(couriers.id, order.courierId)).get()
    : undefined;
  let stopsAway: number | null = null;
  if (active && courier) {
    const mine = await db
      .select({ id: orders.id, assignedAt: orders.assignedAt, createdAt: orders.createdAt })
      .from(orders)
      .where(and(eq(orders.courierId, courier.id), inArray(orders.status, ACTIVE_STATUSES)))
      .all();
    mine.sort(
      (a, b) =>
        (a.assignedAt ?? a.createdAt) - (b.assignedAt ?? b.createdAt) || a.createdAt - b.createdAt,
    );
    const index = mine.findIndex((row) => row.id === order.id);
    stopsAway = index === -1 ? mine.length : mine.length - index;
  }
  const events = await db
    .select({ type: orderEvents.type, at: orderEvents.at })
    .from(orderEvents)
    .where(eq(orderEvents.orderId, order.id))
    .orderBy(orderEvents.at)
    .all();
  const canSharePosition =
    active &&
    !!courier &&
    courier.sharing &&
    courier.state === 'active' &&
    courier.lastLat !== null &&
    courier.lastLng !== null &&
    courier.lastSeenAt !== null;
  // Live position and ETA open only when the driver is on the leg to this delivery.
  const liveTracking = status === 'en_route_dropoff' || status === 'arrived';
  const etaAt = liveTracking ? order.etaAt : null;
  const store = await db.select().from(stores).where(eq(stores.id, order.storeId)).get();
  const window =
    !liveTracking && (active || status === 'pending')
      ? arrivalWindow(order, store, courier?.vehicle as Vehicle | undefined, stopsAway, now)
      : null;
  return {
    orderId: order.id,
    label: `R-${order.number}`,
    publicToken: order.publicToken,
    status,
    shownStatus: shownStatus(status, order.dueAt, now),
    customer: order.customer.split(' ')[0] ?? order.customer,
    destination: { address: order.address, lat: order.destLat, lng: order.destLng },
    courier:
      courier && courier.state === 'active'
        ? { name: courier.name, vehicle: courier.vehicle as Vehicle }
        : null,
    liveTracking,
    window,
    position:
      liveTracking && canSharePosition
        ? {
            lat: courier.lastLat as number,
            lng: courier.lastLng as number,
            at: courier.lastSeenAt as number,
          }
        : null,
    stopsAway,
    etaAt,
    etaMin: etaAt !== null ? Math.max(0, Math.ceil((etaAt - now) / MINUTE)) : null,
    timeline: events
      .filter((event) => PUBLIC_EVENTS.has(event.type))
      .map((event) => ({ type: event.type, at: event.at })),
    receivedBy: status === 'delivered' ? order.receivedBy : null,
    // The recipient hands this code to the courier; it disappears once the order is closed.
    deliveryCode: active || status === 'pending' ? order.recipientCode : null,
    pickup: store ? { name: store.name, lat: store.lat, lng: store.lng } : null,
    updatedAt: now,
  };
}

export type TrackingSnapshot = Awaited<ReturnType<typeof trackingSnapshot>>;

export async function pushTrackingOrder(
  db: AppDb,
  env: Env,
  orderId: string,
  now: number,
): Promise<TrackingSnapshot | null> {
  const order = await db.select().from(orders).where(eq(orders.id, orderId)).get();
  if (!order || !order.publicToken) return null;
  const snapshot = await trackingSnapshot(db, order, now);
  await notify(
    env,
    order.businessId,
    {
      type: 'tracking',
      orderId: order.id,
      snapshot: snapshot as unknown as Record<string, unknown>,
    },
    { channels: ['tracking'], orderId: order.id },
  );
  return snapshot;
}
