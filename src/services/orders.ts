import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { partsOf } from '../domain/address-fields';
import { excessOf, totalCargo } from '../domain/capacity';
import { regionPoint } from '../domain/city';
import { haversineM } from '../domain/geo';
import {
  ACTIVE_STATUSES,
  MAX_ACTIVE_PER_COURIER,
  PROMISE_MS,
  canDo,
  canTransition,
  randomCode,
  rankCandidates,
  type EventType,
  type StoredStatus,
} from '../domain/orders';
import type {
  assignInput,
  orderInput,
  rescheduleInput,
  statusTransitionInput,
} from '../domain/validation';
import type { AppDb } from '../db/client';
import { businesses, couriers, orderEvents, orders, stores } from '../db/schema';
import { newId, randomToken, sha256Hex } from '../lib/crypto';
import { courierPoint, loadContext, routeOf, toCourierDto } from './order-dto';
import { enqueueOrderWebhooks } from './webhooks-out';

type OrderRow = typeof orders.$inferSelect;

export const codeHash = (orderId: string, code: string): Promise<string> =>
  sha256Hex(`${orderId}:${code}`);

export async function recordEvent(
  db: AppDb,
  orderId: string,
  type: EventType,
  at: number,
  extra: { courierId?: string | null; detail?: string } = {},
): Promise<void> {
  await db.insert(orderEvents).values({
    id: newId(),
    orderId,
    type,
    at,
    courierId: extra.courierId ?? null,
    detail: extra.detail ?? '',
  });
  await enqueueOrderWebhooks(db, orderId, type, at);
}

export async function findOrder(
  db: AppDb,
  businessId: string,
  id: string,
): Promise<OrderRow | undefined> {
  return db
    .select()
    .from(orders)
    .where(and(eq(orders.id, id), eq(orders.businessId, businessId)))
    .get();
}

export async function listOrders(db: AppDb, businessId: string): Promise<OrderRow[]> {
  return db
    .select()
    .from(orders)
    .where(eq(orders.businessId, businessId))
    .orderBy(desc(orders.createdAt))
    .limit(300)
    .all();
}

/** A typed pickup is kept as a hidden place, so routing, geofence and tracking work unchanged. */
async function addOneOffPickup(
  db: AppDb,
  businessId: string,
  pickup: NonNullable<z.infer<typeof orderInput>['pickup']>,
): Promise<string> {
  const id = newId();
  await db.insert(stores).values({
    ...partsOf(pickup),
    id,
    businessId,
    name: pickup.name || pickup.address.slice(0, 80),
    address: pickup.address,
    lat: pickup.lat,
    lng: pickup.lng,
    kind: 'adhoc',
    active: 0,
  });
  return id;
}

/** Creates the order and returns the one-time delivery code (only its hash is kept). */
export async function createOrder(
  db: AppDb,
  businessId: string,
  input: z.infer<typeof orderInput>,
  now: number,
): Promise<{ order: OrderRow; code: string } | { error: 'store_not_found' }> {
  const ctx = await loadContext(db, businessId);
  if (input.storeId !== undefined && !ctx.stores.has(input.storeId))
    return { error: 'store_not_found' };
  const storeId = input.storeId ?? (await addOneOffPickup(db, businessId, input.pickup!));
  const counter = await db
    .update(businesses)
    .set({ nextOrderNumber: sql`${businesses.nextOrderNumber} + 1` })
    .where(eq(businesses.id, businessId))
    .returning({ next: businesses.nextOrderNumber })
    .get();
  const id = newId();
  const code = randomCode();
  const dest =
    input.destLat !== undefined && input.destLng !== undefined
      ? { lat: input.destLat, lng: input.destLng }
      : regionPoint(input.region);
  const row: typeof orders.$inferInsert = {
    ...partsOf(input),
    id,
    businessId,
    number: (counter?.next ?? 1) - 1,
    customer: input.customer,
    customerPhone: input.customerPhone,
    address: input.address,
    region: input.region,
    note: input.note,
    storeId,
    destLat: dest.lat,
    destLng: dest.lng,
    codeHash: await codeHash(id, code),
    recipientCode: code,
    weightKg: input.weightKg ?? null,
    volumeM3: input.volumeM3 ?? null,
    dueAt: input.dueAt ?? now + PROMISE_MS,
    createdAt: now,
    publicToken: randomToken(18),
  };
  await db.insert(orders).values(row);
  await recordEvent(db, id, 'created', now);
  const created = await findOrder(db, businessId, id);
  if (!created) throw new Error('order vanished after insert');
  return { order: created, code };
}

export async function activeCount(db: AppDb, courierId: string): Promise<number> {
  const row = await db
    .select({ n: sql<number>`count(*)` })
    .from(orders)
    .where(and(eq(orders.courierId, courierId), inArray(orders.status, ACTIVE_STATUSES)))
    .get();
  return row?.n ?? 0;
}

export type AssignResult =
  'ok' | 'not_found' | 'invalid_state' | 'conflict' | 'courier_unavailable' | 'courier_busy';

/**
 * Assigns or reassigns. The write only lands if the order still has the courier the dispatcher
 * saw (`expectedCourierId`): two dispatchers cannot silently overwrite each other.
 */
export async function assignOrder(
  db: AppDb,
  businessId: string,
  orderId: string,
  input: z.infer<typeof assignInput>,
  now: number,
): Promise<AssignResult> {
  const order = await findOrder(db, businessId, orderId);
  if (!order) return 'not_found';
  if (!canDo('assign', order.status as StoredStatus)) return 'invalid_state';
  if ((order.courierId ?? null) !== input.expectedCourierId) return 'conflict';
  const courier = await db
    .select()
    .from(couriers)
    .where(and(eq(couriers.id, input.courierId), eq(couriers.businessId, businessId)))
    .get();
  if (!courier || courier.state !== 'active' || !courier.sharing) return 'courier_unavailable';
  if (
    courier.id !== order.courierId &&
    (await activeCount(db, courier.id)) >= MAX_ACTIVE_PER_COURIER
  )
    return 'courier_busy';
  const moved = await db
    .update(orders)
    .set({
      courierId: courier.id,
      status: 'assigned',
      version: sql`${orders.version} + 1`,
      assignedAt: now,
      enRoutePickupAt: null,
      pickedUpAt: null,
      enRouteDropoffAt: null,
      arrivedAt: null,
    })
    .where(
      and(
        eq(orders.id, orderId),
        inArray(orders.status, ['pending', ...ACTIVE_STATUSES]),
        order.courierId === null
          ? sql`${orders.courierId} is null`
          : eq(orders.courierId, order.courierId),
      ),
    )
    .returning({ id: orders.id })
    .get();
  if (!moved) return 'conflict';
  await recordEvent(db, orderId, order.courierId ? 'reassigned' : 'assigned', now, {
    courierId: courier.id,
  });
  return 'ok';
}

export async function cancelOrder(
  db: AppDb,
  businessId: string,
  orderId: string,
  now: number,
): Promise<'ok' | 'not_found' | 'invalid_state'> {
  const order = await findOrder(db, businessId, orderId);
  if (!order) return 'not_found';
  if (!canDo('cancel', order.status as StoredStatus)) return 'invalid_state';
  await db
    .update(orders)
    .set({ status: 'canceled', canceledAt: now, version: sql`${orders.version} + 1` })
    .where(eq(orders.id, orderId));
  await recordEvent(db, orderId, 'canceled', now, { courierId: order.courierId });
  return 'ok';
}

export type TransitionResult = 'ok' | 'not_found' | 'invalid_state' | 'conflict';

/** Validated state-machine transition with optimistic version locking. */
export async function transitionOrder(
  db: AppDb,
  businessId: string,
  orderId: string,
  input: z.infer<typeof statusTransitionInput>,
  now: number,
  options: { courierId?: string } = {},
): Promise<TransitionResult> {
  const order = await findOrder(db, businessId, orderId);
  if (!order) return 'not_found';
  if (options.courierId && order.courierId !== options.courierId) return 'not_found';
  if (input.expectedVersion !== undefined && input.expectedVersion !== order.version)
    return 'conflict';
  if (!canTransition(order.status as StoredStatus, input.to)) return 'invalid_state';
  const patch: Partial<typeof orders.$inferInsert> = {
    status: input.to,
    version: sql`${orders.version} + 1` as unknown as number,
  };
  if (input.to === 'en_route_pickup') patch.enRoutePickupAt = now;
  if (input.to === 'picked_up') patch.pickedUpAt = now;
  if (input.to === 'en_route_dropoff') patch.enRouteDropoffAt = now;
  if (input.to === 'arrived') patch.arrivedAt = now;
  if (input.to === 'delivered') patch.deliveredAt = now;
  if (input.to === 'failed') {
    patch.failedAt = now;
    patch.failureReason = input.reason ?? input.note ?? '';
    patch.failureCode = input.code ?? 'other';
  }
  if (input.to === 'canceled') patch.canceledAt = now;
  if (input.to === 'pending') {
    patch.courierId = null;
    patch.assignedAt = null;
    patch.enRoutePickupAt = null;
    patch.pickedUpAt = null;
    patch.enRouteDropoffAt = null;
    patch.arrivedAt = null;
  }
  const moved = await db
    .update(orders)
    .set(patch)
    .where(and(eq(orders.id, orderId), eq(orders.version, input.expectedVersion ?? order.version)))
    .returning({ id: orders.id })
    .get();
  if (!moved) return 'conflict';
  if (input.to === 'pending') {
    if (order.courierId)
      await recordEvent(db, orderId, 'unassigned', now, { courierId: order.courierId });
  } else {
    const eventType: EventType = input.to;
    await recordEvent(db, orderId, eventType, now, {
      courierId: options.courierId ?? order.courierId,
      detail: input.reason ?? input.note ?? '',
    });
  }
  return 'ok';
}

export type RescheduleResult = 'ok' | 'not_found' | 'invalid_state' | 'conflict' | 'past_due';

/** A failed delivery goes back to the queue with a new promise; its history stays on the timeline. */
export async function rescheduleOrder(
  db: AppDb,
  businessId: string,
  orderId: string,
  input: z.infer<typeof rescheduleInput>,
  now: number,
): Promise<RescheduleResult> {
  const order = await findOrder(db, businessId, orderId);
  if (!order) return 'not_found';
  if (order.status !== 'failed') return 'invalid_state';
  if (input.dueAt <= now) return 'past_due';
  const moved = await db
    .update(orders)
    .set({
      status: 'pending',
      courierId: null,
      assignedAt: null,
      enRoutePickupAt: null,
      pickedUpAt: null,
      enRouteDropoffAt: null,
      arrivedAt: null,
      failedAt: null,
      failureReason: '',
      failureCode: '',
      codeAttempts: 0,
      dueAt: input.dueAt,
      etaAt: null,
      etaUpdatedAt: null,
      slaState: '',
      version: sql`${orders.version} + 1`,
    })
    .where(and(eq(orders.id, orderId), eq(orders.version, input.expectedVersion)))
    .returning({ id: orders.id })
    .get();
  if (!moved) return 'conflict';
  await recordEvent(db, orderId, 'rescheduled', now, { detail: String(input.dueAt) });
  return 'ok';
}

/** Couriers ranked for an order: distance from their last known position to the pickup, load, delay. */
export async function candidatesFor(db: AppDb, businessId: string, order: OrderRow, now: number) {
  const ctx = await loadContext(db, businessId);
  const store = ctx.stores.get(order.storeId);
  if (!store) return [];
  const pickup = routeOf(order, store)[0] ?? { lat: store.lat, lng: store.lng };
  const active = [...ctx.couriers.values()].filter((c) => c.state === 'active');
  const open = await db
    .select()
    .from(orders)
    .where(and(eq(orders.businessId, businessId), inArray(orders.status, ACTIVE_STATUSES)))
    .all();
  const ranked = active.map((c) => {
    const point = courierPoint(c);
    const mine = open.filter((o) => o.courierId === c.id);
    const lateMin = Math.max(
      0,
      ...mine.map((o) => (now > o.dueAt ? Math.ceil((now - o.dueAt) / 60_000) : 0)),
    );
    return {
      courierId: c.id,
      distanceM: point ? haversineM(point, pickup) : Number.MAX_SAFE_INTEGER,
      activeCount: mine.length,
      paused: !c.sharing,
      lateMin,
      courier: toCourierDto(c),
      /** Set when taking this load would pass the declared capacity. Informative only. */
      excess: excessOf(totalCargo([...mine.filter((o) => o.id !== order.id), order]), c),
    };
  });
  return rankCandidates(ranked);
}
