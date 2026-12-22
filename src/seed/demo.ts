import { eq } from 'drizzle-orm';
import { gridPoint, STORE_CATALOG, regionPoint } from '../domain/city';
import { planRoute, routeLengthM, type LatLng } from '../domain/geo';
import { PROMISE_MS } from '../domain/orders';
import type { AppDb } from '../db/client';
import { businesses, couriers, orderEvents, orders, positions, stores, users } from '../db/schema';
import { hashPassword, newId, randomToken, sha256Hex } from '../lib/crypto';
import { DAY, MINUTE, startOfLocalDay } from '../lib/time';
import { codeHash } from '../services/orders';
import {
  DELIVERED_PAST,
  DELIVERED_TODAY,
  DEMO_COURIERS,
  OPEN_ORDERS,
  type DemoOrder,
} from './demo-data';

export const DEMO_EMAIL = 'demo@rodek.test';
export const DEMO_PASSWORD = 'demo-rodek-2026';
/** Delivery code of every seeded order (the mockup's demo code). Never shown on screen. */
export const DEMO_CODE = '4271';
/** Invite of a courier nobody has enrolled yet: lets you try the courier app from scratch. */
export const DEMO_INVITE = 'ROTA2026';

interface Ctx {
  db: AppDb;
  businessId: string;
  now: number;
  storeIds: Map<string, { id: string } & LatLng>;
  courierIds: Map<string, string>;
}

function pointAt(route: readonly LatLng[], p: number): LatLng {
  const target = Math.max(0, Math.min(1, p)) * routeLengthM(route);
  let walked = 0;
  for (let i = 1; i < route.length; i += 1) {
    const a = route[i - 1] as LatLng;
    const b = route[i] as LatLng;
    const len = routeLengthM([a, b]);
    if (walked + len >= target || i === route.length - 1) {
      const f = len === 0 ? 0 : (target - walked) / len;
      return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f };
    }
    walked += len;
  }
  return route[route.length - 1] as LatLng;
}

async function insertTrail(
  ctx: Ctx,
  orderId: string,
  courierId: string,
  route: LatLng[],
  from: number,
  to: number,
  upTo: number,
): Promise<LatLng> {
  const steps = 14;
  let last = route[0] as LatLng;
  for (let i = 0; i <= steps; i += 1) {
    const p = (upTo * i) / steps;
    last = pointAt(route, p);
    await ctx.db.insert(positions).values({
      courierId,
      pointId: newId(),
      orderId,
      lat: last.lat,
      lng: last.lng,
      accuracy: 8,
      at: Math.round(from + ((to - from) * i) / steps),
      receivedAt: to,
    });
  }
  return last;
}

const minutesAfter = (start: number, minutes: number): number => start + minutes * MINUTE;

/** When each step of a demo order happened, derived from its state. */
function timeline(ctx: Ctx, d: DemoOrder, assigned: boolean) {
  const createdAt = ctx.now - d.createdAgo * MINUTE;
  const collected = d.state === 'picked_up' || d.state === 'delivered';
  return {
    createdAt,
    assignedAt: assigned ? minutesAfter(createdAt, 2) : null,
    pickedUpAt: collected ? minutesAfter(createdAt, 6) : null,
    deliveredAt: d.state === 'delivered' ? ctx.now - (d.deliveredAgo ?? 0) * MINUTE : null,
  };
}

type Timeline = ReturnType<typeof timeline>;

async function insertEvents(
  ctx: Ctx,
  orderId: string,
  courierId: string | null,
  times: Timeline,
): Promise<void> {
  const events: [string, number | null][] = [
    ['created', times.createdAt],
    ['assigned', times.assignedAt],
    ['picked_up', times.pickedUpAt],
    ['delivered', times.deliveredAt],
  ];
  for (const [type, at] of events) {
    if (at !== null)
      await ctx.db.insert(orderEvents).values({
        id: newId(),
        orderId,
        type,
        at,
        courierId: type === 'created' ? null : courierId,
      });
  }
}

async function placeCourier(ctx: Ctx, id: string, at: LatLng, seenAt: number): Promise<void> {
  await ctx.db
    .update(couriers)
    .set({ lastLat: at.lat, lastLng: at.lng, lastSeenAt: seenAt })
    .where(eq(couriers.id, id));
}

/** Positions the courier on the map: at the store while collecting, along the route afterwards. */
async function insertMovement(
  ctx: Ctx,
  d: DemoOrder,
  order: { id: string; courierId: string; store: LatLng; route: LatLng[] },
  times: Timeline,
): Promise<void> {
  const { id, courierId, store, route } = order;
  if (d.state === 'assigned') return placeCourier(ctx, courierId, store, ctx.now - 7000);
  if (times.pickedUpAt === null) return;
  const end = times.deliveredAt ?? ctx.now;
  const progress = d.state === 'delivered' ? 1 : (d.progress ?? 0.5);
  const last = await insertTrail(ctx, id, courierId, route, times.pickedUpAt, end, progress);
  if (d.state === 'picked_up') await placeCourier(ctx, courierId, last, end - 4000);
}

async function insertOrder(ctx: Ctx, d: DemoOrder, number: number): Promise<void> {
  const store = ctx.storeIds.get(d.store);
  if (!store) throw new Error(`demo store missing: ${d.store}`);
  const id = newId();
  const dest = regionPoint(d.region);
  const route = planRoute(store, dest);
  const courierId = d.courier ? (ctx.courierIds.get(d.courier) ?? null) : null;
  const times = timeline(ctx, d, courierId !== null);
  await ctx.db.insert(orders).values({
    id,
    businessId: ctx.businessId,
    number,
    customer: d.customer,
    customerPhone: `2190000${String(number).slice(-4)}`,
    address: d.address,
    region: d.region,
    note: d.note,
    storeId: store.id,
    destLat: dest.lat,
    destLng: dest.lng,
    status: d.state,
    courierId,
    codeHash: await codeHash(id, DEMO_CODE),
    dueAt: times.createdAt + PROMISE_MS,
    ...times,
    receivedBy: d.state === 'delivered' ? 'Recepção' : '',
    distanceM: times.deliveredAt ? Math.round(routeLengthM(route)) : null,
  });
  await insertEvents(ctx, id, courierId, times);
  if (courierId) await insertMovement(ctx, d, { id, courierId, store, route }, times);
}

async function insertPast(
  ctx: Ctx,
  d: (typeof DELIVERED_PAST)[number],
  number: number,
): Promise<void> {
  const deliveredAt =
    startOfLocalDay(ctx.now) - d.daysAgo * DAY + (d.hour * 60 + d.minute) * MINUTE;
  await insertOrder(
    ctx,
    {
      ...d,
      note: '',
      state: 'delivered',
      createdAgo: (ctx.now - deliveredAt) / MINUTE + d.durationMin,
      deliveredAgo: (ctx.now - deliveredAt) / MINUTE,
    },
    number,
  );
}

/** The demo business and its dispatcher. */
async function insertOwner(db: AppDb, now: number): Promise<string> {
  const businessId = newId();
  await db.insert(businesses).values({
    id: businessId,
    name: 'Rota Horizonte Entregas',
    nextOrderNumber: 2048,
    createdAt: now - 20 * DAY,
  });
  await db.insert(users).values({
    id: newId(),
    businessId,
    email: DEMO_EMAIL,
    name: 'Dora Despacho',
    passwordHash: await hashPassword(DEMO_PASSWORD),
    createdAt: now - 20 * DAY,
  });
  return businessId;
}

async function insertStores(ctx: Ctx): Promise<void> {
  const { db, businessId } = ctx;
  for (const s of STORE_CATALOG) {
    const id = newId();
    const at = gridPoint(s.at);
    await db.insert(stores).values({ id, businessId, name: s.name, ...at });
    ctx.storeIds.set(s.name, { id, ...at });
  }
}

/** The active team plus one invited courier, so the app can be tried from scratch. */
async function insertCouriers(ctx: Ctx): Promise<void> {
  const { db, businessId, now } = ctx;
  for (const c of DEMO_COURIERS) {
    const id = newId();
    await db.insert(couriers).values({
      id,
      businessId,
      name: c.name,
      phone: `2191111${String(1000 + ctx.courierIds.size)}`,
      vehicle: c.vehicle,
      state: 'active',
      sharing: !c.paused,
      sharingChangedAt: c.paused ? now - 40 * MINUTE : null,
      deviceTokenHash: await sha256Hex(randomToken()),
      consentVersion: '1',
      consentedAt: now - 8 * DAY,
      battery: c.battery,
      photoData: c.photo ?? null,
      photoType: c.photo ? 'image/jpeg' : null,
      photoUpdatedAt: c.photo ? now - 9 * DAY : null,
      createdAt: now - 10 * DAY,
    });
    ctx.courierIds.set(c.key, id);
  }
  await db.insert(couriers).values({
    id: newId(),
    businessId,
    name: 'Rui Camargo',
    phone: '21911110000',
    vehicle: 'bike',
    state: 'invited',
    inviteHash: await sha256Hex(DEMO_INVITE),
    inviteExpiresAt: now + 7 * DAY,
    createdAt: now,
  });
}

/** Creates the demo business (stores, couriers, queue, history). Returns what the README documents. */
export async function seedDemo(
  db: AppDb,
  now = Date.now(),
): Promise<{ email: string; password: string }> {
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, DEMO_EMAIL))
    .get();
  if (existing) return { email: DEMO_EMAIL, password: DEMO_PASSWORD };
  const businessId = await insertOwner(db, now);
  const ctx: Ctx = { db, businessId, now, storeIds: new Map(), courierIds: new Map() };
  await insertStores(ctx);
  await insertCouriers(ctx);
  let number = 2041;
  for (const o of [...OPEN_ORDERS, ...DELIVERED_TODAY]) await insertOrder(ctx, o, number++);
  for (const p of DELIVERED_PAST) await insertPast(ctx, p, number++);
  await db.update(businesses).set({ nextOrderNumber: number }).where(eq(businesses.id, businessId));
  return { email: DEMO_EMAIL, password: DEMO_PASSWORD };
}
