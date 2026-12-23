import { partsOf } from '../domain/address-fields';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import type { z } from 'zod';
import {
  deliveryWindowInput,
  searchQuery,
  storeInput,
  storePatchInput,
  teamMemberInput,
  type settingsInput,
  type teamRoleInput,
} from '../domain/validation';
import type { AppDb } from '../db/client';
import {
  businesses,
  couriers,
  deliveryWindows,
  orders,
  sessions,
  stores,
  users,
} from '../db/schema';
import { hashPassword } from '../lib/crypto';

export async function businessSettings(db: AppDb, businessId: string) {
  const row = await db
    .select({
      id: businesses.id,
      name: businesses.name,
      geofenceRadiusM: businesses.geofenceRadiusM,
      timezone: businesses.timezone,
    })
    .from(businesses)
    .where(eq(businesses.id, businessId))
    .get();
  return row ?? null;
}

export async function updateSettings(
  db: AppDb,
  businessId: string,
  input: z.infer<typeof settingsInput>,
) {
  await db
    .update(businesses)
    .set({
      geofenceRadiusM: input.geofenceRadiusM,
      ...(input.name ? { name: input.name } : {}),
    })
    .where(eq(businesses.id, businessId));
  return businessSettings(db, businessId);
}

export async function listTeam(db: AppDb, businessId: string) {
  return db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.businessId, businessId))
    .orderBy(asc(users.createdAt))
    .all();
}

export async function createTeamMember(
  db: AppDb,
  businessId: string,
  input: z.infer<typeof teamMemberInput>,
  now: number,
): Promise<{ member: Awaited<ReturnType<typeof listTeam>>[number] } | { error: 'email_taken' }> {
  const taken = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, input.email))
    .get();
  if (taken) return { error: 'email_taken' };
  const id = crypto.randomUUID();
  await db.insert(users).values({
    id,
    businessId,
    name: input.name,
    email: input.email,
    passwordHash: await hashPassword(input.password),
    role: input.role,
    createdAt: now,
  });
  const member = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, id))
    .get();
  if (!member) throw new Error('team member vanished after insert');
  return { member };
}

async function adminCount(db: AppDb, businessId: string): Promise<number> {
  const row = await db
    .select({ n: sql<number>`count(*)` })
    .from(users)
    .where(and(eq(users.businessId, businessId), eq(users.role, 'admin')))
    .get();
  return row?.n ?? 0;
}

export async function updateTeamRole(
  db: AppDb,
  businessId: string,
  userId: string,
  input: z.infer<typeof teamRoleInput>,
): Promise<'ok' | 'not_found' | 'last_admin'> {
  const target = await db
    .select()
    .from(users)
    .where(and(eq(users.id, userId), eq(users.businessId, businessId)))
    .get();
  if (!target) return 'not_found';
  if (target.role === 'admin' && input.role !== 'admin' && (await adminCount(db, businessId)) <= 1)
    return 'last_admin';
  await db.update(users).set({ role: input.role }).where(eq(users.id, userId));
  return 'ok';
}

export async function removeTeamMember(
  db: AppDb,
  businessId: string,
  userId: string,
  currentUserId: string,
): Promise<'ok' | 'not_found' | 'last_admin' | 'self'> {
  if (userId === currentUserId) return 'self';
  const target = await db
    .select()
    .from(users)
    .where(and(eq(users.id, userId), eq(users.businessId, businessId)))
    .get();
  if (!target) return 'not_found';
  if (target.role === 'admin' && (await adminCount(db, businessId)) <= 1) return 'last_admin';
  await db.delete(sessions).where(eq(sessions.userId, userId));
  await db.delete(users).where(and(eq(users.id, userId), ne(users.id, currentUserId)));
  return 'ok';
}

export async function listStores(db: AppDb, businessId: string) {
  const rows = await db
    .select()
    .from(stores)
    .where(and(eq(stores.businessId, businessId), ne(stores.kind, 'adhoc')))
    .orderBy(asc(stores.name))
    .all();
  const windows = await db
    .select()
    .from(deliveryWindows)
    .where(eq(deliveryWindows.businessId, businessId))
    .orderBy(asc(deliveryWindows.weekday), asc(deliveryWindows.startMinute))
    .all();
  return rows.map((store) => ({
    id: store.id,
    name: store.name,
    address: store.address,
    ...partsOf(store),
    lat: store.lat,
    lng: store.lng,
    active: store.active === 1,
    kind: store.kind,
    origin: store.origin,
    windows: windows
      .filter((w) => w.storeId === store.id)
      .map((w) => ({
        id: w.id,
        weekday: w.weekday,
        startMinute: w.startMinute,
        endMinute: w.endMinute,
      })),
  }));
}

export async function createStore(
  db: AppDb,
  businessId: string,
  input: z.infer<typeof storeInput>,
) {
  const id = crypto.randomUUID();
  await db.insert(stores).values({
    ...partsOf(input),
    id,
    businessId,
    name: input.name,
    address: input.address,
    lat: input.lat,
    lng: input.lng,
    kind: input.kind,
  });
  return { id, ...input, origin: 'user', active: true, windows: [] };
}

export async function updateStore(
  db: AppDb,
  businessId: string,
  storeId: string,
  input: z.infer<typeof storePatchInput>,
): Promise<boolean> {
  const existing = await db
    .select()
    .from(stores)
    .where(and(eq(stores.id, storeId), eq(stores.businessId, businessId), ne(stores.kind, 'adhoc')))
    .get();
  if (!existing) return false;
  await db
    .update(stores)
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.kind !== undefined ? { kind: input.kind } : {}),
      ...(input.address !== undefined ? { address: input.address } : {}),
      // A new address replaces every piece; a change of name or point keeps them.
      ...(input.address !== undefined || input.street !== undefined ? partsOf(input) : {}),
      ...(input.lat !== undefined ? { lat: input.lat } : {}),
      ...(input.lng !== undefined ? { lng: input.lng } : {}),
      ...(input.active !== undefined ? { active: input.active ? 1 : 0 } : {}),
    })
    .where(eq(stores.id, storeId));
  return true;
}

/** A place that already appears on a delivery stays (deactivate it instead). */
export async function removeStore(
  db: AppDb,
  businessId: string,
  storeId: string,
): Promise<'ok' | 'not_found' | 'place_in_use'> {
  const existing = await db
    .select({ id: stores.id })
    .from(stores)
    .where(and(eq(stores.id, storeId), eq(stores.businessId, businessId), ne(stores.kind, 'adhoc')))
    .get();
  if (!existing) return 'not_found';
  const used = await db
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.storeId, storeId))
    .limit(1)
    .get();
  if (used) return 'place_in_use';
  await db.batch([
    db.delete(deliveryWindows).where(eq(deliveryWindows.storeId, storeId)),
    db.delete(stores).where(eq(stores.id, storeId)),
  ]);
  return 'ok';
}

export async function addDeliveryWindow(
  db: AppDb,
  businessId: string,
  storeId: string,
  input: z.infer<typeof deliveryWindowInput>,
  now: number,
): Promise<{ id: string } | null> {
  const store = await db
    .select({ id: stores.id })
    .from(stores)
    .where(and(eq(stores.id, storeId), eq(stores.businessId, businessId)))
    .get();
  if (!store) return null;
  const id = crypto.randomUUID();
  await db.insert(deliveryWindows).values({
    id,
    businessId,
    storeId,
    weekday: input.weekday,
    startMinute: input.startMinute,
    endMinute: input.endMinute,
    createdAt: now,
  });
  return { id };
}

export async function removeDeliveryWindow(
  db: AppDb,
  businessId: string,
  storeId: string,
  windowId: string,
): Promise<boolean> {
  const removed = await db
    .delete(deliveryWindows)
    .where(
      and(
        eq(deliveryWindows.id, windowId),
        eq(deliveryWindows.storeId, storeId),
        eq(deliveryWindows.businessId, businessId),
      ),
    )
    .returning({ id: deliveryWindows.id })
    .get();
  return !!removed;
}

const norm = (value: string): string =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/** Global command-palette search over orders, couriers and stores of one organization. */
export async function globalSearch(db: AppDb, businessId: string, rawQuery: string) {
  const q = rawQuery.trim();
  const result = { q, orders: [] as unknown[], couriers: [] as unknown[], stores: [] as unknown[] };
  if (q.length < searchQuery.min || q.length > searchQuery.max) return result;
  const needle = norm(q);
  const [orderRows, courierRows, storeRows] = await Promise.all([
    db.select().from(orders).where(eq(orders.businessId, businessId)).limit(500).all(),
    db.select().from(couriers).where(eq(couriers.businessId, businessId)).limit(500).all(),
    db
      .select()
      .from(stores)
      .where(and(eq(stores.businessId, businessId), ne(stores.kind, 'adhoc')))
      .limit(200)
      .all(),
  ]);
  result.orders = orderRows
    .filter((o) =>
      norm([`R-${o.number}`, o.customer, o.address, o.note, o.region].join(' ')).includes(needle),
    )
    .slice(0, 20)
    .map((o) => ({
      id: o.id,
      label: `R-${o.number}`,
      customer: o.customer,
      address: o.address,
      status: o.status,
      dueAt: o.dueAt,
      createdAt: o.createdAt,
    }));
  result.couriers = courierRows
    .filter((c) => norm([c.name, c.phone].join(' ')).includes(needle))
    .slice(0, 20)
    .map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      vehicle: c.vehicle,
      state: c.state,
    }));
  result.stores = storeRows
    .filter((s) => norm([s.name, s.address].join(' ')).includes(needle))
    .slice(0, 20)
    .map((s) => ({
      id: s.id,
      name: s.name,
      address: s.address,
      lat: s.lat,
      lng: s.lng,
      active: s.active === 1,
    }));
  return result;
}
