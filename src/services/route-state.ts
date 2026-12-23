/* What a driver's route is right now, and whether it is already in execution. */
import { filledParts, type AddressParts } from '../domain/address-fields';
import { and, asc, desc, eq, inArray, isNotNull, or, gte } from 'drizzle-orm';
import { ACTIVE_STATUSES, type StoredStatus } from '../domain/orders';
import type { AppDb } from '../db/client';
import { couriers, orders, routePlanStops, routePlans } from '../db/schema';
import { HOUR } from '../lib/time';

export type OrderRow = typeof orders.$inferSelect;
export type PlanRow = typeof routePlans.$inferSelect;
export type PlanStopRow = typeof routePlanStops.$inferSelect;

/** Statuses that only exist once the driver has set out. */
const UNDER_WAY: readonly StoredStatus[] = [
  'en_route_pickup',
  'picked_up',
  'en_route_dropoff',
  'arrived',
];
const COLLECTED: readonly StoredStatus[] = ['picked_up', 'en_route_dropoff', 'arrived'];
/** A sent route with only free stops has no order to close it; it counts for one shift. */
const FREE_ROUTE_MS = 12 * HOUR;

export const isOpenStatus = (status: string): boolean =>
  (ACTIVE_STATUSES as readonly string[]).includes(status);

export async function latestPlan(
  db: AppDb,
  businessId: string,
  courierId: string,
): Promise<{ plan: PlanRow; stops: PlanStopRow[] } | null> {
  const plan = await db
    .select()
    .from(routePlans)
    .where(and(eq(routePlans.businessId, businessId), eq(routePlans.assignedCourierId, courierId)))
    .orderBy(desc(routePlans.assignedAt))
    .get();
  if (!plan) return null;
  const stops = await db
    .select()
    .from(routePlanStops)
    .where(eq(routePlanStops.planId, plan.id))
    .orderBy(asc(routePlanStops.seq))
    .all();
  return { plan, stops };
}

export async function ordersOf(
  db: AppDb,
  businessId: string,
  ids: readonly string[],
): Promise<Map<string, OrderRow>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select()
    .from(orders)
    .where(and(eq(orders.businessId, businessId), inArray(orders.id, [...new Set(ids)])))
    .all();
  return new Map(rows.map((row) => [row.id, row]));
}

export async function openOrders(
  db: AppDb,
  businessId: string,
  courierId: string,
): Promise<OrderRow[]> {
  return db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.businessId, businessId),
        eq(orders.courierId, courierId),
        inArray(orders.status, ACTIVE_STATUSES),
      ),
    )
    .orderBy(asc(orders.assignedAt), asc(orders.createdAt))
    .all();
}

/** A plan whose loads are all closed is history: it no longer describes the route. */
export function planFinished(
  stops: readonly PlanStopRow[],
  byId: ReadonlyMap<string, OrderRow>,
  courierId: string,
): boolean {
  const linked = stops.filter((s) => s.orderId !== null);
  if (linked.length === 0) return false;
  return !linked.some((s) => {
    const order = byId.get(s.orderId!);
    return !!order && order.courierId === courierId && isOpenStatus(order.status);
  });
}

/**
 * Drivers whose route is in execution: the central may only propose changes to it. Any of:
 * a load already under way; a load closed since the open ones were handed over (between two
 * stops); or a sent route the driver has accepted and not finished.
 */
export async function driversOnRoute(
  db: AppDb,
  businessId: string,
  now: number,
): Promise<Set<string>> {
  const [fleet, open, closed, accepted] = await Promise.all([
    db
      .select({ id: couriers.id })
      .from(couriers)
      .where(and(eq(couriers.businessId, businessId), eq(couriers.state, 'active')))
      .all(),
    db
      .select()
      .from(orders)
      .where(and(eq(orders.businessId, businessId), inArray(orders.status, ACTIVE_STATUSES)))
      .all(),
    db
      .select({
        courierId: orders.courierId,
        deliveredAt: orders.deliveredAt,
        failedAt: orders.failedAt,
      })
      .from(orders)
      .where(
        and(
          eq(orders.businessId, businessId),
          or(gte(orders.deliveredAt, now - 24 * HOUR), gte(orders.failedAt, now - 24 * HOUR)),
        ),
      )
      .all(),
    db
      .select()
      .from(routePlans)
      .where(
        and(
          eq(routePlans.businessId, businessId),
          eq(routePlans.status, 'acknowledged'),
          isNotNull(routePlans.assignedCourierId),
        ),
      )
      .all(),
  ]);
  const active = new Set(fleet.map((c) => c.id));
  const found = new Set<string>();
  for (const courierId of active) {
    const mine = open.filter((o) => o.courierId === courierId);
    if (mine.length === 0) continue;
    const since = Math.min(...mine.map((o) => o.assignedAt ?? o.createdAt));
    const underWay = mine.some((o) => (UNDER_WAY as readonly string[]).includes(o.status));
    const midRun = closed.some(
      (o) => o.courierId === courierId && (o.deliveredAt ?? o.failedAt ?? 0) >= since,
    );
    if (underWay || midRun) found.add(courierId);
  }
  for (const courierId of new Set(accepted.map((p) => p.assignedCourierId!))) {
    if (found.has(courierId) || !active.has(courierId)) continue;
    const current = await latestPlan(db, businessId, courierId);
    if (!current || current.plan.status !== 'acknowledged') continue;
    const linked = current.stops.filter((s) => s.orderId !== null);
    if (linked.length === 0) {
      if ((current.plan.acknowledgedAt ?? 0) > now - FREE_ROUTE_MS) found.add(courierId);
      continue;
    }
    const byId = await ordersOf(
      db,
      businessId,
      linked.map((s) => s.orderId!),
    );
    if (!planFinished(current.stops, byId, courierId)) found.add(courierId);
  }
  return found;
}

export const isOnRoute = async (
  db: AppDb,
  businessId: string,
  courierId: string,
  now: number,
): Promise<boolean> => (await driversOnRoute(db, businessId, now)).has(courierId);

/** D1 binds at most 100 values per statement and a stop has 30 columns. */
const STOPS_PER_INSERT = 3;

export async function insertStops(
  db: AppDb,
  rows: readonly (typeof routePlanStops.$inferInsert)[],
): Promise<void> {
  for (let i = 0; i < rows.length; i += STOPS_PER_INSERT)
    await db.insert(routePlanStops).values(rows.slice(i, i + STOPS_PER_INSERT));
}

export interface RouteStop extends Partial<AddressParts> {
  key: string;
  kind: 'pickup' | 'dropoff' | 'single';
  label: string;
  lat: number;
  lng: number;
  orderId: string | null;
}

export interface StopOrder
  extends
    Pick<OrderRow, 'id' | 'number' | 'customer' | 'status' | 'destLat' | 'destLng'>,
    Partial<AddressParts> {
  store: { name: string; lat: number; lng: number } & Partial<AddressParts>;
}

export function stopsOfOrder(order: StopOrder): RouteStop[] {
  const dropoff: RouteStop = {
    ...filledParts(order),
    key: `${order.id}:dropoff`,
    kind: 'dropoff',
    label: `R-${order.number} · ${order.customer}`,
    lat: order.destLat,
    lng: order.destLng,
    orderId: order.id,
  };
  if ((COLLECTED as readonly string[]).includes(order.status)) return [dropoff];
  return [
    {
      ...filledParts(order.store),
      key: `${order.id}:pickup`,
      kind: 'pickup',
      label: `R-${order.number} · ${order.store.name}`,
      lat: order.store.lat,
      lng: order.store.lng,
      orderId: order.id,
    },
    dropoff,
  ];
}

const planKey = (stop: Pick<PlanStopRow, 'id' | 'orderId' | 'type'>): string =>
  stop.orderId ? `${stop.orderId}:${stop.type}` : stop.id;

/**
 * Stops still ahead, in the order the driver will take them: the sent route first, then loads
 * handed over outside it.
 */
export function remainingStops(
  planStops: readonly PlanStopRow[],
  open: readonly StopOrder[],
): RouteStop[] {
  const pending = new Map(open.flatMap(stopsOfOrder).map((s) => [s.key, s]));
  const route: RouteStop[] = [];
  for (const stop of planStops) {
    if (stop.type === 'start' || stop.type === 'end') continue;
    const key = planKey(stop);
    if (stop.orderId) {
      const found = pending.get(key);
      if (!found) continue;
      route.push(found);
      pending.delete(key);
      continue;
    }
    route.push({
      ...filledParts(stop),
      key,
      kind: stop.type as RouteStop['kind'],
      label: stop.label,
      lat: stop.lat,
      lng: stop.lng,
      orderId: null,
    });
  }
  return [...route, ...pending.values()];
}
