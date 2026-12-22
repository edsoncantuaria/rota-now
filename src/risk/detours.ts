/* Driver detours: recorded once, shown to dispatch, and fed back into the risk of the area. */
import { and, desc, eq, gte, inArray } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { couriers, driverDetours, orders, riskEvents, routePlans } from '../db/schema';
import type { CourierAuth, Env } from '../env';
import { newId } from '../lib/crypto';
import { DAY } from '../lib/time';
import { notify } from '../live/notify';
import { createAlert } from '../services/alerts';
import { CONFIRMING_DRIVERS, EVENT_DEFAULTS, type DetourCategory } from './categories';
import { distanceM } from './geo';
import { detourEvent } from './providers/driver-detour';
import { RECURRENCE_WINDOW_DAYS } from './score';
import { eventStatement, toEvent } from './store';

export interface DetourInput {
  clientId: string;
  category: DetourCategory;
  reason: string;
  note?: string | undefined;
  lat: number;
  lng: number;
  accuracy?: number | undefined;
  orderId?: string | undefined;
  routeId?: string | undefined;
  at: number;
}

const DRIVER = 'driver';

async function ownOrderId(db: AppDb, auth: CourierAuth, orderId: string | undefined) {
  if (!orderId) return null;
  const row = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.businessId, auth.businessId)))
    .get();
  return row?.id ?? null;
}

async function ownRouteId(db: AppDb, auth: CourierAuth, routeId: string | undefined) {
  if (!routeId) return null;
  const row = await db
    .select({ id: routePlans.id })
    .from(routePlans)
    .where(and(eq(routePlans.id, routeId), eq(routePlans.businessId, auth.businessId)))
    .get();
  return row?.id ?? null;
}

/** Earlier reports of the same thing at the same spot, while they are still relevant. */
async function matching(db: AppDb, businessId: string, input: DetourInput, at: number) {
  const defaults = EVENT_DEFAULTS[input.reason];
  if (!defaults) return [];
  const rows = await db
    .select()
    .from(driverDetours)
    .where(
      and(
        eq(driverDetours.businessId, businessId),
        eq(driverDetours.reason, input.reason),
        gte(driverDetours.reportedAt, at - defaults.ttlHours * 3_600_000),
      ),
    )
    .all();
  return rows.filter(
    (row) => distanceM([row.lng, row.lat], [input.lng, input.lat]) <= defaults.radiusM,
  );
}

const findDetour = (db: AppDb, courierId: string, clientId: string) =>
  db
    .select()
    .from(driverDetours)
    .where(and(eq(driverDetours.courierId, courierId), eq(driverDetours.clientId, clientId)))
    .get();

async function eventIdOf(db: AppDb, externalRef: string) {
  const row = await db
    .select({ id: riskEvents.id })
    .from(riskEvents)
    .where(and(eq(riskEvents.provider, DRIVER), eq(riskEvents.externalRef, externalRef)))
    .get();
  return row?.id ?? null;
}

export async function reportDetour(
  db: AppDb,
  env: Env,
  auth: CourierAuth,
  input: DetourInput,
  now: number,
): Promise<{ id: string; eventId: string | null; duplicate: boolean; confirmed: boolean }> {
  const repeated = await findDetour(db, auth.courierId, input.clientId);
  if (repeated)
    return { id: repeated.id, eventId: repeated.riskEventId, duplicate: true, confirmed: false };

  // A device clock ahead of the server must not stretch how long the report counts.
  const at = Math.min(input.at, now);
  const earlier = await matching(db, auth.businessId, input, at);
  const drivers = new Set([...earlier.map((d) => d.courierId), auth.courierId]).size;
  const report = { ...input, courierId: auth.courierId, at };
  const event = detourEvent(report, drivers);
  let eventId: string | null = null;
  if (event) {
    await eventStatement(db, DRIVER, auth.businessId, event, now);
    eventId = await eventIdOf(db, event.externalRef);
    if (event.confirmed) {
      const ids = earlier.flatMap((d) => (d.riskEventId ? [d.riskEventId] : []));
      if (ids.length > 0)
        await db
          .update(riskEvents)
          .set({ confirmed: 1, severity: EVENT_DEFAULTS[input.reason]!.severity })
          .where(and(inArray(riskEvents.id, ids), eq(riskEvents.businessId, auth.businessId)));
    }
  }
  const id = newId();
  const orderId = await ownOrderId(db, auth, input.orderId);
  await db
    .insert(driverDetours)
    .values({
      id,
      businessId: auth.businessId,
      courierId: auth.courierId,
      orderId,
      routeId: await ownRouteId(db, auth, input.routeId),
      category: input.category,
      reason: input.reason,
      note: input.note ?? '',
      lat: input.lat,
      lng: input.lng,
      accuracyM: input.accuracy ?? null,
      reportedAt: at,
      clientId: input.clientId,
      riskEventId: eventId,
      createdAt: now,
    })
    .onConflictDoNothing();
  const courier = await db
    .select({ name: couriers.name })
    .from(couriers)
    .where(eq(couriers.id, auth.courierId))
    .get();
  const data = {
    detourId: id,
    category: input.category,
    reason: input.reason,
    note: input.note ?? '',
    lat: input.lat,
    lng: input.lng,
    courierName: courier?.name ?? '',
    orderId,
    eventId,
    confirmed: drivers >= CONFIRMING_DRIVERS,
  };
  await createAlert(
    db,
    env,
    auth.businessId,
    {
      // The hazard outlives the delivery, so closing the order must not close this alert.
      courierId: auth.courierId,
      type: 'detour',
      severity: input.category === 'danger' ? 'critical' : 'warning',
      message: `${input.category}/${input.reason}`,
      data,
      dedupeKey: `detour:${id}`,
    },
    now,
  );
  if (eventId) await notify(env, auth.businessId, { type: 'risk' });
  return { id, eventId, duplicate: false, confirmed: data.confirmed };
}

export async function listDetours(db: AppDb, businessId: string, now: number) {
  const rows = await db
    .select({
      detour: driverDetours,
      courierName: couriers.name,
    })
    .from(driverDetours)
    .leftJoin(couriers, eq(couriers.id, driverDetours.courierId))
    .where(
      and(
        eq(driverDetours.businessId, businessId),
        gte(driverDetours.reportedAt, now - RECURRENCE_WINDOW_DAYS * DAY),
      ),
    )
    .orderBy(desc(driverDetours.reportedAt))
    .limit(200)
    .all();
  return rows.map(({ detour, courierName }) => ({
    id: detour.id,
    courierId: detour.courierId,
    courierName: courierName ?? '',
    orderId: detour.orderId,
    routeId: detour.routeId,
    category: detour.category,
    reason: detour.reason,
    note: detour.note,
    lat: detour.lat,
    lng: detour.lng,
    accuracy: detour.accuracyM,
    at: detour.reportedAt,
    eventId: detour.riskEventId,
  }));
}

export async function recentDetourPoints(db: AppDb, businessId: string, now: number) {
  return db
    .select({
      courierId: driverDetours.courierId,
      lat: driverDetours.lat,
      lng: driverDetours.lng,
    })
    .from(driverDetours)
    .where(
      and(
        eq(driverDetours.businessId, businessId),
        gte(driverDetours.reportedAt, now - RECURRENCE_WINDOW_DAYS * DAY),
      ),
    )
    .limit(2000)
    .all();
}

/** The dispatcher vouches for a driver report: full severity, and it may now block. */
export async function confirmEvent(
  db: AppDb,
  env: Env,
  businessId: string,
  eventId: string,
): Promise<boolean> {
  const row = await db
    .select()
    .from(riskEvents)
    .where(and(eq(riskEvents.id, eventId), eq(riskEvents.businessId, businessId)))
    .get();
  if (!row) return false;
  const event = toEvent(row);
  await db
    .update(riskEvents)
    .set({
      confirmed: 1,
      severity: EVENT_DEFAULTS[event.category]?.severity ?? event.severity,
    })
    .where(eq(riskEvents.id, eventId));
  await notify(env, businessId, { type: 'risk' });
  return true;
}
