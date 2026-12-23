import { partsOf } from '../domain/address-fields';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { totalCargo, type Cargo } from '../domain/capacity';
import { REGIONS, type RegionId } from '../domain/city';
import { haversineM, planRoute, progressOnRoute, routeLengthM, type LatLng } from '../domain/geo';
import {
  ACTIVE_STATUSES,
  etaMinutes,
  isActive,
  minutesLate,
  shownStatus,
  type StoredStatus,
  type Vehicle,
} from '../domain/orders';
import type { AppDb } from '../db/client';
import { couriers, orderEvents, orders, payments, positions, stores } from '../db/schema';
import { toPaymentDto } from '../payments/dto';
import { shownSpeedKmh, type GpsSignal } from '../domain/gps';
import { gpsFlags } from './gps';
import { driversOnRoute } from './route-state';

type OrderRow = typeof orders.$inferSelect;
type CourierRow = typeof couriers.$inferSelect;
type StoreRow = typeof stores.$inferSelect;

export interface BusinessContext {
  stores: Map<string, StoreRow>;
  couriers: Map<string, CourierRow>;
  /** Approved payments per order: the part of the fee already paid. */
  paid: Map<string, number>;
  /** Open GPS anti-fraud signals per courier. */
  gpsFlags: Map<string, GpsSignal[]>;
  /** Drivers whose route is in execution. */
  onRoute: Set<string>;
  /** Declared weight and volume of the loads each driver holds now. */
  cargo: Map<string, Cargo>;
}

export async function loadContext(db: AppDb, businessId: string): Promise<BusinessContext> {
  const [storeRows, courierRows, paidRows, flags, onRoute, held] = await Promise.all([
    db.select().from(stores).where(eq(stores.businessId, businessId)).all(),
    db.select().from(couriers).where(eq(couriers.businessId, businessId)).all(),
    db
      .select({ orderId: payments.orderId, total: sql<number>`sum(${payments.amountCents})` })
      .from(payments)
      .where(and(eq(payments.businessId, businessId), eq(payments.status, 'approved')))
      .groupBy(payments.orderId)
      .all(),
    gpsFlags(db, businessId, Date.now()),
    driversOnRoute(db, businessId, Date.now()),
    db
      .select({ courierId: orders.courierId, weightKg: orders.weightKg, volumeM3: orders.volumeM3 })
      .from(orders)
      .where(and(eq(orders.businessId, businessId), inArray(orders.status, ACTIVE_STATUSES)))
      .all(),
  ]);
  return {
    gpsFlags: flags,
    onRoute,
    cargo: new Map(
      courierRows.map((c) => [c.id, totalCargo(held.filter((o) => o.courierId === c.id))]),
    ),
    stores: new Map(storeRows.map((s) => [s.id, s])),
    couriers: new Map(courierRows.map((c) => [c.id, c])),
    paid: new Map(
      paidRows
        .filter((r): r is { orderId: string; total: number } => r.orderId !== null)
        .map((r) => [r.orderId, r.total]),
    ),
  };
}

export const label = (number: number): string => `R-${number}`;

export type CourierPoint = LatLng & {
  at: number;
  speedKmh: number | null;
  heading: number | null;
};

export function courierPoint(courier: CourierRow | undefined): CourierPoint | null {
  if (
    !courier ||
    courier.lastLat === null ||
    courier.lastLng === null ||
    courier.lastSeenAt === null
  )
    return null;
  return {
    lat: courier.lastLat,
    lng: courier.lastLng,
    at: courier.lastSeenAt,
    speedKmh: shownSpeedKmh(courier.lastSpeedMps),
    heading: courier.lastHeading,
  };
}

export function routeOf(order: OrderRow, store: StoreRow): LatLng[] {
  return planRoute({ lat: store.lat, lng: store.lng }, { lat: order.destLat, lng: order.destLng });
}

function remainingM(order: OrderRow, route: LatLng[], point: LatLng | null): number {
  const total = routeLengthM(route);
  if (!point) return total;
  if (
    order.status === 'picked_up' ||
    order.status === 'en_route_dropoff' ||
    order.status === 'arrived'
  )
    return total * (1 - progressOnRoute(route, point));
  return haversineM(point, route[0] as LatLng) + total;
}

export function toCourierDto(
  c: CourierRow,
  flags: Map<string, GpsSignal[]> = new Map(),
  onRoute: ReadonlySet<string> = new Set(),
  cargo: ReadonlyMap<string, Cargo> = new Map(),
) {
  return {
    id: c.id,
    name: c.name,
    firstName: c.name.split(' ')[0] ?? c.name,
    phone: c.phone,
    vehicle: c.vehicle as Vehicle,
    capacityKg: c.capacityKg,
    capacityM3: c.capacityM3,
    cargo: cargo.get(c.id) ?? { weightKg: 0, volumeM3: 0 },
    state: c.state,
    sharing: c.sharing,
    sharingChangedAt: c.sharingChangedAt,
    battery: c.battery,
    lastSeenAt: c.lastSeenAt,
    position: courierPoint(c),
    consentedAt: c.consentedAt,
    inviteExpiresAt: c.inviteExpiresAt,
    gpsFlags: flags.get(c.id) ?? [],
    onRoute: onRoute.has(c.id),
    photoUrl: c.photoData ? `/api/couriers/${c.id}/photo?v=${c.photoUpdatedAt ?? 0}` : null,
  };
}

/** Dispatcher-facing order: stored facts plus everything derived at read time (late, route, progress, ETA). */
export function toOrderDto(order: OrderRow, ctx: BusinessContext, now: number) {
  const store = ctx.stores.get(order.storeId);
  if (!store) throw new Error(`order ${order.id} points to a missing store`);
  const courier = order.courierId ? ctx.couriers.get(order.courierId) : undefined;
  const route = routeOf(order, store);
  const status = order.status as StoredStatus;
  const point = isActive(status) ? courierPoint(courier) : null;
  const done = status === 'delivered';
  const progress = done
    ? 1
    : (status === 'picked_up' || status === 'en_route_dropoff' || status === 'arrived') && point
      ? progressOnRoute(route, point)
      : 0;
  const live = isActive(status);
  return {
    id: order.id,
    number: order.number,
    label: label(order.number),
    status: shownStatus(status, order.dueAt, now),
    storedStatus: status,
    customer: order.customer,
    customerPhone: order.customerPhone,
    address: order.address,
    ...partsOf(order),
    region: order.region,
    regionName: REGIONS[order.region as RegionId]?.name ?? order.region,
    note: order.note,
    store: {
      id: store.id,
      name: store.name,
      address: store.address,
      ...partsOf(store),
      lat: store.lat,
      lng: store.lng,
    },
    dest: { lat: order.destLat, lng: order.destLng },
    weightKg: order.weightKg,
    volumeM3: order.volumeM3,
    route,
    courier: courier ? toCourierDto(courier, ctx.gpsFlags, ctx.onRoute, ctx.cargo) : null,
    position: point,
    progress,
    paidCents: ctx.paid.get(order.id) ?? 0,
    etaMin:
      live && courier
        ? etaMinutes(remainingM(order, route, point), courier.vehicle as Vehicle)
        : null,
    lateMin: minutesLate(status, order.dueAt, now),
    locked: order.codeAttempts >= 3,
    version: order.version,
    publicToken: order.publicToken,
    trackPath: order.publicToken ? `/track/${order.publicToken}` : null,
    etaAt: order.etaAt,
    etaUpdatedAt: order.etaUpdatedAt,
    slaState: order.slaState,
    createdAt: order.createdAt,
    dueAt: order.dueAt,
    assignedAt: order.assignedAt,
    enRoutePickupAt: order.enRoutePickupAt,
    pickedUpAt: order.pickedUpAt,
    enRouteDropoffAt: order.enRouteDropoffAt,
    arrivedAt: order.arrivedAt,
    deliveredAt: order.deliveredAt,
    failedAt: order.failedAt,
    failureReason: order.failureReason,
    failureCode: order.failureCode,
    canceledAt: order.canceledAt,
  };
}

export type OrderDto = ReturnType<typeof toOrderDto>;

/** Detail adds the timeline, the recorded trail and the receipt data. */
export async function toOrderDetail(db: AppDb, order: OrderRow, ctx: BusinessContext, now: number) {
  const [events, trail] = await Promise.all([
    db
      .select()
      .from(orderEvents)
      .where(eq(orderEvents.orderId, order.id))
      .orderBy(orderEvents.at)
      .all(),
    db
      .select()
      .from(positions)
      .where(eq(positions.orderId, order.id))
      .orderBy(positions.at)
      .limit(2000)
      .all(),
  ]);
  const base = toOrderDto(order, ctx, now);
  const enRoute =
    trail.find((p) => order.pickedUpAt !== null && p.at >= order.pickedUpAt)?.at ??
    order.pickedUpAt;
  const charges = await db
    .select()
    .from(payments)
    .where(eq(payments.orderId, order.id))
    .orderBy(payments.createdAt)
    .all();
  return {
    ...base,
    events: events.map((e) => ({ type: e.type, at: e.at, detail: e.detail })),
    trail: trail.map((p) => ({ lat: p.lat, lng: p.lng, at: p.at })),
    enRouteAt: enRoute,
    receivedBy: order.receivedBy,
    distanceM: order.distanceM,
    payments: charges.map(toPaymentDto),
    durationMin: order.deliveredAt
      ? Math.max(1, Math.round((order.deliveredAt - order.createdAt) / 60_000))
      : null,
  };
}
