import { and, eq, inArray, ne } from 'drizzle-orm';
import type { z } from 'zod';
import type { courierInput, enrollInput } from '../domain/validation';
import type { AppDb } from '../db/client';
import { couriers, orders } from '../db/schema';
import { NO_POSITION } from '../jobs/retention';
import { newId, randomToken, sha256Hex } from '../lib/crypto';
import { DAY } from '../lib/time';
import { recordEvent } from './orders';

export const INVITE_TTL = 7 * DAY;
export const PAIRING_TTL = 24 * 60 * 60_000;
export const ENROLL_LIMIT = { max: 10, windowMs: 15 * 60_000 };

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
): Promise<{ code: string; payload: string; expiresAt: number } | null> {
  const courier = await db
    .select()
    .from(couriers)
    .where(and(eq(couriers.id, id), eq(couriers.businessId, businessId)))
    .get();
  if (!courier || courier.state === 'removed') return null;
  const { invite, fields } = await inviteFields(now, PAIRING_TTL);
  await db
    .update(couriers)
    .set({ ...fields, state: courier.state === 'active' ? courier.state : 'invited' })
    .where(eq(couriers.id, id));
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
  return true;
}

/** Creates the courier in the "invited" state; the plain invite code is returned once. */
export async function createCourier(
  db: AppDb,
  businessId: string,
  input: z.infer<typeof courierInput>,
  now: number,
): Promise<{ id: string; invite: string }> {
  const id = newId();
  const { invite, fields } = await inviteFields(now);
  await db.insert(couriers).values({
    id,
    businessId,
    name: input.name,
    phone: input.phone,
    vehicle: input.vehicle,
    createdAt: now,
    ...fields,
  });
  return { id, invite };
}

export async function reissueInvite(
  db: AppDb,
  businessId: string,
  id: string,
  now: number,
): Promise<string | null> {
  const courier = await db
    .select()
    .from(couriers)
    .where(and(eq(couriers.id, id), eq(couriers.businessId, businessId)))
    .get();
  if (!courier || courier.state === 'removed') return null;
  const { invite, fields } = await inviteFields(now);
  await db
    .update(couriers)
    .set({ ...fields, deviceTokenHash: null, state: 'invited' })
    .where(eq(couriers.id, id));
  return invite;
}

/** Trades an invite plus the explicit consent for the device token the app keeps. */
export async function enrollCourier(
  db: AppDb,
  input: z.infer<typeof enrollInput>,
  now: number,
): Promise<{ token: string; courierId: string; businessId: string } | { error: 'invalid_invite' }> {
  const courier = await db
    .select()
    .from(couriers)
    .where(eq(couriers.inviteHash, await sha256Hex(input.invite)))
    .get();
  if (!courier || courier.state === 'removed' || (courier.inviteExpiresAt ?? 0) < now)
    return { error: 'invalid_invite' };
  const token = randomToken();
  await db
    .update(couriers)
    .set({
      state: 'active',
      inviteHash: null,
      inviteExpiresAt: null,
      deviceTokenHash: await sha256Hex(token),
      consentVersion: input.consentVersion,
      consentedAt: now,
      sharing: true,
      sharingChangedAt: now,
    })
    .where(eq(couriers.id, courier.id));
  return { token, courierId: courier.id, businessId: courier.businessId };
}

export async function courierByToken(
  db: AppDb,
  token: string,
): Promise<{ id: string; businessId: string } | null> {
  const row = await db
    .select({ id: couriers.id, businessId: couriers.businessId })
    .from(couriers)
    .where(and(eq(couriers.deviceTokenHash, await sha256Hex(token)), eq(couriers.state, 'active')))
    .get();
  return row ?? null;
}

/** Removes the courier: the device token stops working and their open orders go back to the queue. */
export async function removeCourier(
  db: AppDb,
  businessId: string,
  id: string,
  now: number,
): Promise<string[] | null> {
  const courier = await db
    .select()
    .from(couriers)
    .where(
      and(eq(couriers.id, id), eq(couriers.businessId, businessId), ne(couriers.state, 'removed')),
    )
    .get();
  if (!courier) return null;
  const open = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.courierId, id), inArray(orders.status, ['assigned', 'picked_up'])))
    .all();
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
  if (open.length > 0) {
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
  }
  return open.map((o) => o.id);
}

/** The courier leaves from the app: the device token is revoked and a new invite is needed to come back. */
export async function leave(db: AppDb, courierId: string): Promise<void> {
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
