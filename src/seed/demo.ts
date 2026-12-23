import { eventStatement } from '../risk/store';
import { eq } from 'drizzle-orm';
import { ensureBaseline, type BaselineEnv } from '../risk/baseline';
import { DEMO_EVENT_TTL_MS } from '../risk/demo-events';
import { deleteBusinessData } from '../services/account';
import { DEMO_EMAIL } from '../demo';
import { bearingDeg, planRoute, routeLengthM, type LatLng } from '../domain/geo';
import { DEMO_SPEED_MPS } from './demo-motion';
import { PROMISE_MS } from '../domain/orders';
import type { AppDb } from '../db/client';
import {
  businesses,
  chatMessages,
  couriers,
  occurrences,
  orderEvents,
  orders,
  pods,
  positions,
  riskEvents,
  stores,
  users,
} from '../db/schema';
import { audit } from '../services/courier-audit';
import { hashPassword, newId, randomToken, sha256Hex } from '../lib/crypto';
import { DAY, MINUTE, startOfLocalDay } from '../lib/time';
import { codeHash } from '../services/orders';
import {
  DELIVERED_PAST,
  DELIVERED_TODAY,
  DEMO_COURIERS,
  DEMO_PLACES,
  OPEN_ORDERS,
  type DemoOrder,
  type DemoState,
} from './demo-data';
import { DEMO_POD_PHOTO } from './pod-photo';

export { DEMO_EMAIL };
export const DEMO_PASSWORD = 'demo-rotanow-2026';
/** Delivery code of every seeded order (the mockup's demo code). Never shown on screen. */
export const DEMO_CODE = '4271';
/** Invite of a courier nobody has enrolled yet: lets you try the courier app from scratch. */
export const DEMO_INVITE = 'ROTA2026';

const POD_SIGNATURE = btoa(
  '<svg xmlns="http://www.w3.org/2000/svg" width="220" height="80"><path d="M8 62 C40 8 70 78 110 34 S170 12 212 54" fill="none" stroke="#16222b" stroke-width="3"/></svg>',
);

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
): Promise<{ at: LatLng; heading: number }> {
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
  return { at: last, heading: bearingDeg(pointAt(route, Math.max(0, upTo - 0.05)), last) };
}

const minutesAfter = (start: number, minutes: number): number => start + minutes * MINUTE;

function timeline(ctx: Ctx, d: DemoOrder, assigned: boolean) {
  const createdAt = ctx.now - d.createdAgo * MINUTE;
  const rank: Record<DemoState, number> = {
    pending: 0,
    assigned: 1,
    en_route_pickup: 2,
    picked_up: 3,
    en_route_dropoff: 4,
    arrived: 5,
    delivered: 6,
    failed: 3,
    canceled: 0,
  };
  const step = rank[d.state];
  const deliveredAt = d.state === 'delivered' ? ctx.now - (d.deliveredAgo ?? 0) * MINUTE : null;
  return {
    createdAt,
    assignedAt: assigned ? minutesAfter(createdAt, 2) : null,
    enRoutePickupAt: assigned && step >= 2 ? minutesAfter(createdAt, 3) : null,
    pickedUpAt: step >= 3 ? minutesAfter(createdAt, 8) : null,
    enRouteDropoffAt: step >= 4 ? minutesAfter(createdAt, 9) : null,
    arrivedAt: d.state === 'arrived' ? ctx.now - 2 * MINUTE : step >= 5 ? deliveredAt : null,
    deliveredAt,
    failedAt: d.state === 'failed' ? ctx.now - d.createdAgo * MINUTE + 20 * MINUTE : null,
    canceledAt: null as number | null,
  };
}

type Timeline = ReturnType<typeof timeline>;

async function insertEvents(
  ctx: Ctx,
  orderId: string,
  courierId: string | null,
  d: DemoOrder,
  times: Timeline,
): Promise<void> {
  const events: [string, number | null][] = [
    ['created', times.createdAt],
    ['assigned', times.assignedAt],
    ['en_route_pickup', times.enRoutePickupAt],
    ['picked_up', times.pickedUpAt],
    ['en_route_dropoff', times.enRouteDropoffAt],
    ['arrived', times.arrivedAt],
    ['delivered', times.deliveredAt],
    ['failed', times.failedAt],
  ];
  for (const [type, at] of events) {
    if (at !== null)
      await ctx.db.insert(orderEvents).values({
        id: newId(),
        orderId,
        type,
        at,
        courierId: type === 'created' ? null : courierId,
        detail: type === 'failed' ? (d.failureReason ?? '') : '',
      });
  }
}

async function placeCourier(
  ctx: Ctx,
  id: string,
  at: LatLng,
  seenAt: number,
  motion: { speed: number; heading: number | null } = { speed: 0, heading: null },
): Promise<void> {
  await ctx.db
    .update(couriers)
    .set({
      lastLat: at.lat,
      lastLng: at.lng,
      lastSeenAt: seenAt,
      lastSpeedMps: motion.speed,
      lastHeading: motion.heading,
    })
    .where(eq(couriers.id, id));
}

/** Speed of the vehicle that carries a demo order. */
const cruise = (d: DemoOrder): number =>
  DEMO_SPEED_MPS[DEMO_COURIERS.find((c) => c.key === d.courier)?.vehicle ?? 'moto'];

async function insertMovement(
  ctx: Ctx,
  d: DemoOrder,
  order: { id: string; courierId: string; store: LatLng; dest: LatLng; route: LatLng[] },
  times: Timeline,
): Promise<LatLng | null> {
  const { id, courierId, store, dest, route } = order;
  if (d.state === 'assigned' || d.state === 'en_route_pickup') {
    const at = d.state === 'en_route_pickup' ? pointAt([store, dest], 0.05) : store;
    const motion =
      d.state === 'en_route_pickup'
        ? { speed: cruise(d), heading: bearingDeg(dest, store) }
        : { speed: 0, heading: null };
    await placeCourier(ctx, courierId, at, ctx.now - 7000, motion);
    return at;
  }
  if (times.pickedUpAt === null) return null;
  const end = times.deliveredAt ?? ctx.now;
  const progress = d.state === 'delivered' || d.state === 'arrived' ? 1 : (d.progress ?? 0.5);
  const last = await insertTrail(ctx, id, courierId, route, times.pickedUpAt, end, progress);
  if (d.state !== 'delivered')
    await placeCourier(ctx, courierId, last.at, end - 4000, {
      speed: d.state === 'arrived' ? 0 : cruise(d),
      heading: last.heading,
    });
  return last.at;
}

interface InsertedOrder {
  id: string;
  courierId: string | null;
  deliveredAt: number | null;
  dest: LatLng;
}

async function insertOrder(ctx: Ctx, d: DemoOrder, number: number): Promise<InsertedOrder> {
  const store = ctx.storeIds.get(d.store);
  if (!store) throw new Error(`demo store missing: ${d.store}`);
  const id = newId();
  const dest = { lat: d.lat, lng: d.lng };
  const route = planRoute(store, dest);
  const courierId = d.courier ? (ctx.courierIds.get(d.courier) ?? null) : null;
  const times = timeline(ctx, d, courierId !== null);
  const etaAt =
    d.state === 'delivered' || d.state === 'canceled' || d.state === 'failed'
      ? null
      : ctx.now + 8 * MINUTE;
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
    recipientCode: DEMO_CODE,
    dueAt: times.createdAt + PROMISE_MS,
    ...times,
    failureReason: d.failureReason ?? '',
    etaAt,
    etaUpdatedAt: etaAt ? ctx.now : null,
    slaState:
      etaAt && (etaAt > times.createdAt + PROMISE_MS || ctx.now > times.createdAt + PROMISE_MS)
        ? 'late'
        : 'on_time',
    receivedBy: d.state === 'delivered' ? 'Recepção' : '',
    distanceM: times.deliveredAt ? Math.round(routeLengthM(route)) : null,
    publicToken: randomToken(18),
  });
  await insertEvents(ctx, id, courierId, d, times);
  if (courierId) await insertMovement(ctx, d, { id, courierId, store, dest, route }, times);
  return { id, courierId, deliveredAt: times.deliveredAt, dest };
}

async function insertPast(
  ctx: Ctx,
  d: (typeof DELIVERED_PAST)[number],
  number: number,
): Promise<InsertedOrder> {
  const deliveredAt =
    startOfLocalDay(ctx.now) - d.daysAgo * DAY + (d.hour * 60 + d.minute) * MINUTE;
  return insertOrder(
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
    name: 'Rota Horizonte Logística e Distribuição',
    nextOrderNumber: 2048,
    createdAt: now - 20 * DAY,
  });
  await db.insert(users).values({
    id: newId(),
    businessId,
    email: DEMO_EMAIL,
    name: 'Dora Despacho',
    passwordHash: await hashPassword(DEMO_PASSWORD),
    role: 'admin',
    createdAt: now - 20 * DAY,
  });
  return businessId;
}

async function insertStores(ctx: Ctx): Promise<void> {
  const { db, businessId } = ctx;
  for (const s of DEMO_PLACES) {
    const id = newId();
    const at = { lat: s.lat, lng: s.lng };
    await db.insert(stores).values({
      id,
      businessId,
      name: s.name,
      address: s.address,
      lat: s.lat,
      lng: s.lng,
      kind: s.kind,
    });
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
      deviceHash: await sha256Hex(randomToken()),
      deviceName: 'Demo Android',
      lastAccessAt: now - (c.paused ? 40 : 1) * MINUTE,
      consentVersion: '1',
      consentedAt: now - 8 * DAY,
      battery: c.battery,
      createdAt: now - 10 * DAY,
    });
    ctx.courierIds.set(c.key, id);
    await audit(db, { businessId, courierId: id, action: 'created', at: now - 10 * DAY });
    const paired = { action: 'activated', at: now - 8 * DAY, detail: 'Demo Android' } as const;
    await audit(db, { businessId, courierId: id, ...paired });
  }
  await db.insert(couriers).values({
    id: newId(),
    businessId,
    name: 'Rui Camargo',
    phone: '21911110000',
    vehicle: 'moto',
    state: 'invited',
    inviteHash: await sha256Hex(DEMO_INVITE),
    inviteExpiresAt: now + 7 * DAY,
    createdAt: now,
  });
}

async function insertDemoProofAndChat(ctx: Ctx, delivered: InsertedOrder[]): Promise<void> {
  const { db, businessId, now } = ctx;
  const withPod = delivered.find((o) => o.courierId !== null);
  if (withPod?.courierId && withPod.deliveredAt) {
    await db.insert(pods).values({
      orderId: withPod.id,
      businessId,
      courierId: withPod.courierId,
      receivedBy: 'Recepção',
      photoData: DEMO_POD_PHOTO,
      photoType: 'image/jpeg',
      signatureData: POD_SIGNATURE,
      signatureType: 'image/svg+xml',
      lat: withPod.dest.lat,
      lng: withPod.dest.lng,
      capturedAt: withPod.deliveredAt,
      createdAt: withPod.deliveredAt,
    });
    await db.insert(orderEvents).values({
      id: newId(),
      orderId: withPod.id,
      type: 'pod',
      at: withPod.deliveredAt,
      courierId: withPod.courierId,
      detail: JSON.stringify({
        receivedBy: 'Recepção',
        lat: withPod.dest.lat,
        lng: withPod.dest.lng,
      }),
    });
  }
  const martaId = ctx.courierIds.get('marta');
  const active = await db
    .select({
      id: orders.id,
      courierId: orders.courierId,
      number: orders.number,
      status: orders.status,
    })
    .from(orders)
    .where(eq(orders.businessId, businessId))
    .all();
  const activeOrder = active.find((o) => o.courierId === martaId && o.number === 2041) ?? active[0];
  if (activeOrder && activeOrder.courierId) {
    await db.insert(chatMessages).values([
      {
        id: newId(),
        businessId,
        orderId: activeOrder.id,
        courierId: activeOrder.courierId,
        sender: 'dispatch',
        body: 'Manifesto liberado; descarga na doca 2.',
        at: now - 6 * MINUTE,
        readAt: now - 5 * MINUTE,
      },
      {
        id: newId(),
        businessId,
        orderId: activeOrder.id,
        courierId: activeOrder.courierId,
        sender: 'courier',
        body: 'Carga coletada, a caminho da entrega.',
        at: now - 2 * MINUTE,
        readAt: null,
      },
    ]);
  }
  if (martaId) {
    await db.insert(chatMessages).values({
      id: newId(),
      businessId,
      orderId: null,
      courierId: martaId,
      sender: 'dispatch',
      body: 'Retirar o coletor de carga novo no depósito antes da janela.',
      at: now - 30 * MINUTE,
      readAt: null,
    });
  }
  const failed = active.find((o) => o.status === 'failed');
  if (failed) {
    await db.insert(occurrences).values({
      id: newId(),
      businessId,
      orderId: failed.id,
      courierId: ctx.courierIds.get('iara') ?? null,
      reason: 'absent',
      note: 'Recebedor ausente; portaria não recebeu a carga.',
      at: now - 10 * MINUTE,
    });
  }
}

/** Two made-up live events, under the provider `demo` so every screen labels them as such. */
async function insertDemoRisk(ctx: Ctx): Promise<void> {
  const { db, businessId, now } = ctx;
  const events = [
    { ref: 'barricade', category: 'barricade', severity: 0.9, lat: -22.9206, lng: -43.1762 },
    { ref: 'flooding', category: 'flooding', severity: 0.7, lat: -22.9446, lng: -43.1822 },
  ];
  for (const event of events)
    await eventStatement(
      db,
      'demo',
      businessId,
      {
        externalRef: `${businessId}:${event.ref}`,
        category: event.category,
        severity: event.severity,
        lat: event.lat,
        lng: event.lng,
        radiusM: event.category === 'barricade' ? 120 : 200,
        occurredAt: now,
        expiresAt: now + DEMO_EVENT_TTL_MS,
        confirmed: true,
        payload: { demonstration: true },
      },
      now,
    );
}

export interface SeedDemoOptions {
  /** Risk baseline settings (the bundled public zones are loaded with the seed). */
  env?: BaselineEnv;
  /** Erases the previous demo business first, so the data starts fresh for the current time. */
  reset?: boolean;
}

/** Creates the demo business (stores, couriers, queue, history, POD, chat, risk zones and events). */
export async function seedDemo(
  db: AppDb,
  now = Date.now(),
  options: SeedDemoOptions = {},
): Promise<{ email: string; password: string }> {
  const existing = await db
    .select({ id: users.id, businessId: users.businessId })
    .from(users)
    .where(eq(users.email, DEMO_EMAIL))
    .get();
  if (existing) {
    if (!options.reset) return { email: DEMO_EMAIL, password: DEMO_PASSWORD };
    await deleteBusinessData(db, existing.businessId);
    await db.delete(riskEvents).where(eq(riskEvents.provider, 'demo'));
  }
  const businessId = await insertOwner(db, now);
  const ctx: Ctx = { db, businessId, now, storeIds: new Map(), courierIds: new Map() };
  await insertStores(ctx);
  await insertCouriers(ctx);
  let number = 2041;
  const delivered: InsertedOrder[] = [];
  for (const o of [...OPEN_ORDERS, ...DELIVERED_TODAY]) {
    const inserted = await insertOrder(ctx, o, number++);
    if (o.state === 'delivered') delivered.push(inserted);
  }
  for (const p of DELIVERED_PAST) {
    const past = await insertPast(ctx, p, number++);
    delivered.push(past);
  }
  await db.update(businesses).set({ nextOrderNumber: number }).where(eq(businesses.id, businessId));
  await insertDemoProofAndChat(ctx, delivered);
  await insertDemoRisk(ctx);
  await ensureBaseline(db, options.env ?? {}, now);
  return { email: DEMO_EMAIL, password: DEMO_PASSWORD };
}
