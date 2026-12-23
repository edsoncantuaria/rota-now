import { and, eq, inArray, ne } from 'drizzle-orm';
import type { Capacity } from '../domain/capacity';
import type { z } from 'zod';
import type { courierInput, enrollInput } from '../domain/validation';
import type { AppDb } from '../db/client';
import { businesses, couriers, orders } from '../db/schema';
import { NO_POSITION } from '../jobs/retention';
import { newId, randomToken, sha256Hex } from '../lib/crypto';
import { DAY } from '../lib/time';
import { audit, codeWasUsed, type Actor } from './courier-audit';
import { recordEvent } from './orders';

export const INVITE_TTL = 7 * DAY;
export const PAIRING_TTL = 24 * 60 * 60_000;
export const ENROLL_LIMIT = { max: 10, windowMs: 15 * 60_000 };
const OPEN_STATUSES = ['assigned', 'en_route_pickup', 'picked_up', 'en_route_dropoff', 'arrived'];

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newInviteCode = (): string =>
  [...crypto.getRandomValues(new Uint8Array(8))]
    .map((b) => INVITE_ALPHABET[b % INVITE_ALPHABET.length])
    .join('');

const inviteFields = async (now: number, ttl = INVITE_TTL) => {
  const invite = newInviteCode();
  return {
    invite,
    fields: { inviteHash: await sha256Hex(invite), inviteExpiresAt: now + ttl },
  };
};

/** QR payload the courier app scans; the code is also usable by typing it. */
export const pairingPayload = (code: string, server: string): string =>
  `rotanow://pair?code=${encodeURIComponent(code)}&server=${encodeURIComponent(server)}`;

/** Issues (or replaces) a pairing code and returns the QR payload once; only its hash is stored. */
export async function issuePairing(
  db: AppDb,
  businessId: string,
  id: string,
  server: string,
  now: number,
  actor?: Actor,
): Promise<{ code: string; payload: string; expiresAt: number } | 'suspended' | null> {
  const courier = await db
    .select()
    .from(couriers)
    .where(and(eq(couriers.id, id), eq(couriers.businessId, businessId)))
    .get();
  if (!courier || courier.state === 'removed') return null;
  if (courier.state === 'suspended') return 'suspended';
  const { invite, fields } = await inviteFields(now, PAIRING_TTL);
  // An active phone keeps working until the new code is redeemed; any other token is dropped.
  const reset = courier.state === 'active' ? {} : { state: 'invited', deviceTokenHash: null };
  await db
    .update(couriers)
    .set({ ...fields, ...reset })
    .where(eq(couriers.id, id));
  await audit(db, { businessId, courierId: id, action: 'code_issued', at: now, actor });
  return {
    code: invite,
    payload: pairingPayload(invite, server),
    expiresAt: now + PAIRING_TTL,
  };
}

/** Revokes any pending pairing code; the current device token keeps working. */
export async function revokePairing(
  db: AppDb,
  businessId: string,
  id: string,
  now: number,
  actor?: Actor,
): Promise<boolean> {
  const courier = await db
    .select({ id: couriers.id })
    .from(couriers)
    .where(
      and(eq(couriers.id, id), eq(couriers.businessId, businessId), ne(couriers.state, 'removed')),
    )
    .get();
  if (!courier) return false;
  await db
    .update(couriers)
    .set({ inviteHash: null, inviteExpiresAt: null })
    .where(eq(couriers.id, id));
  await audit(db, { businessId, courierId: id, action: 'code_revoked', at: now, actor });
  return true;
}

export async function setCapacity(
  db: AppDb,
  businessId: string,
  id: string,
  capacity: Capacity,
): Promise<boolean> {
  const rows = await db
    .update(couriers)
    .set(capacity)
    .where(
      and(eq(couriers.id, id), eq(couriers.businessId, businessId), ne(couriers.state, 'removed')),
    )
    .returning({ id: couriers.id })
    .all();
  return rows.length > 0;
}

/** Creates the courier in the "invited" state; the plain invite code is returned once. */
export async function createCourier(
  db: AppDb,
  businessId: string,
  input: z.infer<typeof courierInput>,
  now: number,
  actor?: Actor,
): Promise<{ id: string; invite: string }> {
  const id = newId();
  const { invite, fields } = await inviteFields(now);
  await db.insert(couriers).values({
    id,
    businessId,
    name: input.name,
    phone: input.phone,
    vehicle: input.vehicle,
    capacityKg: input.capacityKg ?? null,
    capacityM3: input.capacityM3 ?? null,
    createdAt: now,
    ...fields,
  });
  await audit(db, { businessId, courierId: id, action: 'created', at: now, actor });
  return { id, invite };
}

export async function reissueInvite(
  db: AppDb,
  businessId: string,
  id: string,
  now: number,
  actor?: Actor,
): Promise<string | 'suspended' | null> {
  const courier = await db
    .select()
    .from(couriers)
    .where(and(eq(couriers.id, id), eq(couriers.businessId, businessId)))
    .get();
  if (!courier || courier.state === 'removed') return null;
  if (courier.state === 'suspended') return 'suspended';
  const { invite, fields } = await inviteFields(now);
  await db
    .update(couriers)
    .set({ ...fields, deviceTokenHash: null, state: 'invited' })
    .where(eq(couriers.id, id));
  await audit(db, { businessId, courierId: id, action: 'code_issued', at: now, actor });
  return invite;
}

export type CodeError = 'invalid' | 'expired' | 'used';

export interface Enrolment {
  token: string;
  courierId: string;
  businessId: string;
  courierName: string;
  business: string;
  state: 'active' | 'pending';
}

/**
 * Trades a one-time code plus the explicit consent for the device token the app keeps. The token
 * is bound to the phone; a different phone than the last one waits for the company's approval.
 */
export async function enrollCourier(
  db: AppDb,
  input: z.infer<typeof enrollInput>,
  now: number,
): Promise<Enrolment | { error: CodeError }> {
  const codeHash = await sha256Hex(input.invite);
  const courier = await db.select().from(couriers).where(eq(couriers.inviteHash, codeHash)).get();
  if (!courier || courier.state === 'removed' || courier.state === 'suspended')
    return { error: (await codeWasUsed(db, codeHash)) ? 'used' : 'invalid' };
  if ((courier.inviteExpiresAt ?? 0) < now) return { error: 'expired' };
  const token = randomToken();
  const deviceHash = await sha256Hex(input.deviceId);
  const state = courier.deviceHash && courier.deviceHash !== deviceHash ? 'pending' : 'active';
  // The hash in the condition makes the code single-use even with concurrent attempts.
  const claimed = await db
    .update(couriers)
    .set({
      state,
      inviteHash: null,
      inviteExpiresAt: null,
      deviceTokenHash: await sha256Hex(token),
      deviceHash,
      deviceName: input.deviceName,
      lastAccessAt: now,
      consentVersion: input.consentVersion,
      consentedAt: now,
      sharing: true,
      sharingChangedAt: now,
    })
    .where(and(eq(couriers.id, courier.id), eq(couriers.inviteHash, codeHash)))
    .returning({ id: couriers.id });
  if (claimed.length === 0) return { error: 'used' };
  await audit(db, {
    businessId: courier.businessId,
    courierId: courier.id,
    action: state === 'active' ? 'activated' : 'activation_pending',
    at: now,
    detail: input.deviceName,
    codeHash,
  });
  const owner = await db
    .select({ name: businesses.name })
    .from(businesses)
    .where(eq(businesses.id, courier.businessId))
    .get();
  return {
    token,
    courierId: courier.id,
    businessId: courier.businessId,
    courierName: courier.name,
    business: owner?.name ?? '',
    state,
  };
}

/** Puts the driver's unfinished orders back in the queue. */
export async function releaseOpenOrders(db: AppDb, id: string, now: number): Promise<string[]> {
  const open = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.courierId, id), inArray(orders.status, OPEN_STATUSES)))
    .all();
  if (open.length === 0) return [];
  await db
    .update(orders)
    .set({ status: 'pending', courierId: null, assignedAt: null, pickedUpAt: null })
    .where(
      inArray(
        orders.id,
        open.map((o) => o.id),
      ),
    );
  for (const o of open) await recordEvent(db, o.id, 'unassigned', now, { courierId: id });
  return open.map((o) => o.id);
}

/** Removes the courier: the device token stops working and their open orders go back to the queue. */
export async function removeCourier(
  db: AppDb,
  businessId: string,
  id: string,
  now: number,
  actor?: Actor,
): Promise<string[] | null> {
  const courier = await db
    .select()
    .from(couriers)
    .where(
      and(eq(couriers.id, id), eq(couriers.businessId, businessId), ne(couriers.state, 'removed')),
    )
    .get();
  if (!courier) return null;
  await db
    .update(couriers)
    .set({
      state: 'removed',
      removedAt: now,
      deviceTokenHash: null,
      inviteHash: null,
      sharing: false,
      photoData: null,
      photoType: null,
      photoUpdatedAt: null,
      ...NO_POSITION,
    })
    .where(eq(couriers.id, id));
  const released = await releaseOpenOrders(db, id, now);
  await audit(db, { businessId, courierId: id, action: 'removed', at: now, actor });
  return released;
}

/** The courier leaves from the app: the device token is revoked and a new invite is needed to come back. */
export async function leave(
  db: AppDb,
  courierId: string,
  businessId: string,
  now: number,
): Promise<void> {
  await db
    .update(couriers)
    .set({
      state: 'invited',
      deviceTokenHash: null,
      inviteHash: null,
      inviteExpiresAt: null,
      sharing: false,
      ...NO_POSITION,
    })
    .where(eq(couriers.id, courierId));
  await audit(db, { businessId, courierId, action: 'left', at: now });
}

/** Sets (or replaces) the courier photo; the caller validated the bytes. */
export async function setCourierPhoto(
  db: AppDb,
  businessId: string,
  id: string,
  photo: { data: string; type: string },
  now: number,
): Promise<boolean> {
  const courier = await db
    .select({ id: couriers.id })
    .from(couriers)
    .where(
      and(eq(couriers.id, id), eq(couriers.businessId, businessId), ne(couriers.state, 'removed')),
    )
    .get();
  if (!courier) return false;
  await db
    .update(couriers)
    .set({ photoData: photo.data, photoType: photo.type, photoUpdatedAt: now })
    .where(eq(couriers.id, id));
  return true;
}

export async function removeCourierPhoto(
  db: AppDb,
  businessId: string,
  id: string,
): Promise<boolean> {
  const courier = await db
    .select({ id: couriers.id })
    .from(couriers)
    .where(
      and(eq(couriers.id, id), eq(couriers.businessId, businessId), ne(couriers.state, 'removed')),
    )
    .get();
  if (!courier) return false;
  await db
    .update(couriers)
    .set({ photoData: null, photoType: null, photoUpdatedAt: null })
    .where(eq(couriers.id, id));
  return true;
}

export async function courierPhoto(
  db: AppDb,
  businessId: string,
  id: string,
): Promise<{ data: string; type: string } | null> {
  const row = await db
    .select({ data: couriers.photoData, type: couriers.photoType })
    .from(couriers)
    .where(and(eq(couriers.id, id), eq(couriers.businessId, businessId)))
    .get();
  return row?.data && row.type ? { data: row.data, type: row.type } : null;
}
