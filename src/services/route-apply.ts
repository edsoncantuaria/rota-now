/* The writes of a route change, shared by the direct path and by an accepted proposal. */
import { filledParts, partsOf } from '../domain/address-fields';
import { and, eq, inArray } from 'drizzle-orm';
import type { LatLng } from '../domain/geo';
import { routePoints } from '../domain/routing';
import type { StoredStatus, Vehicle } from '../domain/orders';
import type { AppDb } from '../db/client';
import { couriers, routePlanStops, routePlans, stores } from '../db/schema';
import type { Env } from '../env';
import { newId } from '../lib/crypto';
import { notify } from '../live/notify';
import { resolveOrderAlerts } from './alerts';
import { assignOrder, cancelOrder, findOrder, transitionOrder, type AssignResult } from './orders';
import { assignPlan } from './planning';
import {
  isOpenStatus,
  latestPlan,
  openOrders,
  ordersOf,
  planFinished,
  stopsOfOrder,
  insertStops,
  type PlanStopRow,
} from './route-state';
import { pushTrackingOrder } from './tracking';

export interface Removal {
  to: 'canceled' | 'pending' | 'failed';
  reason?: string;
  code?: string;
  note?: string;
}

const toCourier = (courierId: string) => ({ channels: ['courier' as const], courierId });

async function writeSequence(db: AppDb, stops: readonly PlanStopRow[]): Promise<void> {
  for (const [index, stop] of stops.entries())
    if (stop.seq !== index + 1)
      await db
        .update(routePlanStops)
        .set({ seq: index + 1 })
        .where(eq(routePlanStops.id, stop.id));
}

async function redrawPlan(
  db: AppDb,
  env: Env,
  planId: string,
  stops: readonly LatLng[],
  vehicle: Vehicle,
  now: number,
): Promise<void> {
  const drawn = stops.length > 1 ? await routePoints(env, stops, { vehicle }) : null;
  await db
    .update(routePlans)
    .set({
      geometryJson: drawn ? JSON.stringify(drawn.geometry) : null,
      distanceM: drawn ? Math.round(drawn.distanceM) : 0,
      durationS: drawn ? Math.round(drawn.durationS) : 0,
      updatedAt: now,
    })
    .where(eq(routePlans.id, planId));
}

/** Keeps the sent route of a driver equal to the loads they actually carry. */
export async function syncPlan(
  db: AppDb,
  env: Env,
  businessId: string,
  courierId: string,
  now: number,
): Promise<void> {
  const current = await latestPlan(db, businessId, courierId);
  if (!current) return;
  const open = await openOrders(db, businessId, courierId);
  const byId = await ordersOf(
    db,
    businessId,
    current.stops.flatMap((s) => (s.orderId ? [s.orderId] : [])),
  );
  // The loads that just left still count, so an emptied route is cleared instead of kept.
  const gone = current.stops.filter((s) => {
    if (!s.orderId) return false;
    const order = byId.get(s.orderId);
    if (!order || order.courierId !== courierId) return true;
    return order.status === 'canceled';
  });
  const goneIds = new Set(gone.map((s) => s.id));
  const kept = current.stops.filter((s) => !goneIds.has(s.id));
  const planned = new Set(kept.flatMap((s) => (s.orderId ? [s.orderId] : [])));
  const extra = open.filter((o) => !planned.has(o.id));
  const finished = planFinished(current.stops, byId, courierId) && gone.length === 0;
  if (finished || (gone.length === 0 && extra.length === 0)) return;

  const storeRows = await db.select().from(stores).where(eq(stores.businessId, businessId)).all();
  const storeOf = new Map(storeRows.map((s) => [s.id, s]));
  const added: PlanStopRow[] = extra.flatMap((order) => {
    const store = storeOf.get(order.storeId);
    if (!store) return [];
    return stopsOfOrder({ ...order, store }).map((stop) => ({
      ...partsOf(stop),
      id: newId(),
      planId: current.plan.id,
      businessId,
      seq: 0,
      type: stop.kind,
      label: stop.label,
      lat: stop.lat,
      lng: stop.lng,
      orderId: order.id,
      pairId: order.id,
      readyFrom: null,
      dueBy: order.dueAt,
      serviceMinutes: 3,
      eta: null,
      serviceStart: null,
      waitMs: null,
      marginMin: null,
      feasible: 1,
      infeasibleReason: '',
      legGeometryJson: null,
      legDistanceM: null,
      legDurationS: null,
    }));
  });
  if (gone.length > 0)
    await db.delete(routePlanStops).where(
      inArray(
        routePlanStops.id,
        gone.map((s) => s.id),
      ),
    );
  await insertStops(db, added);
  const end = kept.filter((s) => s.type === 'end');
  const ordered = [...kept.filter((s) => s.type !== 'end'), ...added, ...end];
  await writeSequence(db, ordered);
  const courier = await db.select().from(couriers).where(eq(couriers.id, courierId)).get();
  await redrawPlan(db, env, current.plan.id, ordered, (courier?.vehicle ?? 'moto') as Vehicle, now);
}

export async function applyAssign(
  db: AppDb,
  env: Env,
  businessId: string,
  orderId: string,
  courierId: string,
  expectedCourierId: string | null,
  now: number,
): Promise<AssignResult> {
  const result = await assignOrder(db, businessId, orderId, { courierId, expectedCourierId }, now);
  if (result !== 'ok') return result;
  await syncPlan(db, env, businessId, courierId, now);
  await notify(env, businessId, { type: 'order', orderId });
  await notify(
    env,
    businessId,
    { type: 'order_assigned', courierId, orderId, assignedAt: now },
    toCourier(courierId),
  );
  if (expectedCourierId && expectedCourierId !== courierId) {
    await syncPlan(db, env, businessId, expectedCourierId, now);
    await notify(
      env,
      businessId,
      { type: 'order_canceled', courierId: expectedCourierId, orderId },
      toCourier(expectedCourierId),
    );
  }
  await pushTrackingOrder(db, env, orderId, now);
  return 'ok';
}

/** Takes a load off its driver's route: canceled, back to the queue, or recorded as failed. */
export async function applyRemoval(
  db: AppDb,
  env: Env,
  businessId: string,
  orderId: string,
  change: Removal,
  now: number,
  expectedVersion?: number,
): Promise<'ok' | 'not_found' | 'invalid_state' | 'conflict'> {
  const before = await findOrder(db, businessId, orderId);
  const result =
    change.to === 'canceled' && expectedVersion === undefined
      ? await cancelOrder(db, businessId, orderId, now)
      : await transitionOrder(
          db,
          businessId,
          orderId,
          {
            to: change.to,
            reason: change.reason,
            code: change.code as never,
            note: change.note,
            expectedVersion,
          },
          now,
        );
  if (result !== 'ok') return result;
  await resolveOrderAlerts(db, businessId, orderId, now);
  await notify(env, businessId, { type: 'order', orderId });
  const courierId = before?.courierId;
  if (courierId) {
    await syncPlan(db, env, businessId, courierId, now);
    await notify(
      env,
      businessId,
      change.to === 'failed'
        ? { type: 'order', orderId }
        : { type: 'order_canceled', courierId, orderId },
      toCourier(courierId),
    );
  }
  await pushTrackingOrder(db, env, orderId, now);
  return 'ok';
}

export interface PlanLoad {
  orderId: string;
  expectedCourierId: string | null;
}

/** Sends a saved route and hands its loads to the driver. Returns how many could not move. */
export async function applyPlan(
  db: AppDb,
  env: Env,
  businessId: string,
  planId: string,
  courierId: string,
  loads: readonly PlanLoad[],
  now: number,
): Promise<{ result: 'ok' | 'not_found' | 'courier_unavailable'; skipped: number }> {
  const result = await assignPlan(db, env, businessId, planId, courierId, now);
  if (result !== 'ok') return { result, skipped: 0 };
  let skipped = 0;
  for (const load of loads) {
    const order = await findOrder(db, businessId, load.orderId);
    if (!order || (order.courierId === courierId && isOpenStatus(order.status))) continue;
    const moved = await assignOrder(
      db,
      businessId,
      load.orderId,
      { courierId, expectedCourierId: load.expectedCourierId },
      now,
    );
    if (moved !== 'ok') {
      // A load already closed simply leaves the route.
      if (!['delivered', 'failed', 'canceled'].includes(order.status as StoredStatus)) skipped += 1;
      continue;
    }
    await notify(env, businessId, { type: 'order', orderId: load.orderId });
    if (load.expectedCourierId) {
      await syncPlan(db, env, businessId, load.expectedCourierId, now);
      await notify(
        env,
        businessId,
        { type: 'order_canceled', courierId: load.expectedCourierId, orderId: load.orderId },
        toCourier(load.expectedCourierId),
      );
    }
    await pushTrackingOrder(db, env, load.orderId, now);
  }
  await syncPlan(db, env, businessId, courierId, now);
  return { result: 'ok', skipped };
}

export async function applyReorder(
  db: AppDb,
  env: Env,
  businessId: string,
  planId: string,
  stopIds: readonly string[],
  now: number,
): Promise<'ok' | 'not_found' | 'invalid_order'> {
  const plan = await db
    .select()
    .from(routePlans)
    .where(and(eq(routePlans.id, planId), eq(routePlans.businessId, businessId)))
    .get();
  if (!plan) return 'not_found';
  const stops = (
    await db.select().from(routePlanStops).where(eq(routePlanStops.planId, planId)).all()
  ).sort((a, b) => a.seq - b.seq);
  const movable = stops.filter((s) => s.type !== 'start' && s.type !== 'end');
  const byId = new Map(movable.map((s) => [s.id, s]));
  if (
    stopIds.length !== movable.length ||
    new Set(stopIds).size !== stopIds.length ||
    stopIds.some((id) => !byId.has(id))
  )
    return 'invalid_order';
  const ordered = [
    ...stops.filter((s) => s.type === 'start'),
    ...stopIds.map((id) => byId.get(id)!),
    ...stops.filter((s) => s.type === 'end'),
  ];
  await writeSequence(db, ordered);
  const courierId = plan.assignedCourierId;
  const courier = courierId
    ? await db.select().from(couriers).where(eq(couriers.id, courierId)).get()
    : undefined;
  await redrawPlan(db, env, planId, ordered, (courier?.vehicle ?? 'moto') as Vehicle, now);
  if (courierId)
    await notify(
      env,
      businessId,
      {
        type: 'route_reordered',
        courierId,
        planId,
        stops: ordered.map((s, index) => ({
          ...filledParts(s),
          seq: index + 1,
          type: s.type,
          label: s.label,
          lat: s.lat,
          lng: s.lng,
          orderId: s.orderId,
          eta: s.eta,
        })),
      },
      toCourier(courierId),
    );
  return 'ok';
}
