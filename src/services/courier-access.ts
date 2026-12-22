/* Credentialing decisions: who may use the app for this company, and from which phone. */
import { and, eq, ne } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { couriers } from '../db/schema';
import { NO_POSITION } from '../jobs/retention';
import { sha256Hex } from '../lib/crypto';
import { audit, type Actor, type AuditAction } from './courier-audit';
import { releaseOpenOrders } from './couriers';

export type AccessChange = 'approve' | 'suspend' | 'reactivate' | 'revoke';

/** Allowed current states, resulting state and audit entry of each decision. */
const CHANGES: Record<AccessChange, { from: string[]; to: string; action: AuditAction }> = {
  approve: { from: ['pending'], to: 'active', action: 'approved' },
  suspend: { from: ['active'], to: 'suspended', action: 'suspended' },
  reactivate: { from: ['suspended'], to: 'active', action: 'reactivated' },
  revoke: { from: ['invited', 'pending', 'active', 'suspended'], to: 'revoked', action: 'revoked' },
};

export async function changeAccess(
  db: AppDb,
  businessId: string,
  id: string,
  change: AccessChange,
  actor: Actor,
  now: number,
): Promise<{ state: string; released: string[] } | { error: 'not_found' | 'invalid_state' }> {
  const courier = await db
    .select({ state: couriers.state })
    .from(couriers)
    .where(
      and(eq(couriers.id, id), eq(couriers.businessId, businessId), ne(couriers.state, 'removed')),
    )
    .get();
  if (!courier) return { error: 'not_found' };
  const { from, to, action } = CHANGES[change];
  if (!from.includes(courier.state)) return { error: 'invalid_state' };
  const presence =
    to === 'active'
      ? { sharing: true, sharingChangedAt: now }
      : { sharing: false, sharingChangedAt: now, ...NO_POSITION };
  // A revoked token is kept only so the app can be told why it stopped working.
  const codes = to === 'revoked' ? { inviteHash: null, inviteExpiresAt: null } : {};
  await db
    .update(couriers)
    .set({ state: to, ...presence, ...codes })
    .where(eq(couriers.id, id));
  const released = to === 'revoked' ? await releaseOpenOrders(db, id, now) : [];
  await audit(db, { businessId, courierId: id, action, at: now, actor });
  return { state: to, released };
}

const REFUSED: Record<string, { status: 401 | 403; error: string }> = {
  revoked: { status: 401, error: 'revoked' },
  suspended: { status: 403, error: 'suspended' },
  pending: { status: 403, error: 'pending_approval' },
};
const ACCESS_STAMP_MS = 60_000;

export type DeviceAccess =
  { courierId: string; businessId: string } | { status: 401 | 403; error: string };

/** Resolves a bearer token to its driver, checking the phone it was issued to and its standing. */
export async function authorizeDevice(
  db: AppDb,
  token: string,
  deviceId: string,
  now: number,
): Promise<DeviceAccess> {
  const unauthenticated = { status: 401, error: 'unauthenticated' } as const;
  if (!token) return unauthenticated;
  const row = await db
    .select({
      id: couriers.id,
      businessId: couriers.businessId,
      state: couriers.state,
      deviceHash: couriers.deviceHash,
      lastAccessAt: couriers.lastAccessAt,
    })
    .from(couriers)
    .where(eq(couriers.deviceTokenHash, await sha256Hex(token)))
    .get();
  if (!row) return unauthenticated;
  const deviceHash = deviceId ? await sha256Hex(deviceId) : null;
  if (row.deviceHash && row.deviceHash !== deviceHash)
    return { status: 401, error: 'device_mismatch' };
  const refused = REFUSED[row.state];
  if (!refused && row.state !== 'active') return unauthenticated;
  // Tokens issued before device binding take the first phone that identifies itself.
  const bind = !row.deviceHash && deviceHash ? deviceHash : null;
  if (bind || now - (row.lastAccessAt ?? 0) >= ACCESS_STAMP_MS)
    await db
      .update(couriers)
      .set({ lastAccessAt: now, ...(bind ? { deviceHash: bind } : {}) })
      .where(eq(couriers.id, row.id));
  return refused ?? { courierId: row.id, businessId: row.businessId };
}
