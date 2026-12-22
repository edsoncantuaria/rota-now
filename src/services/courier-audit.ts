import { and, desc, eq } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { courierAudit } from '../db/schema';
import { newId } from '../lib/crypto';

export type AuditAction =
  | 'created'
  | 'code_issued'
  | 'code_revoked'
  | 'activated'
  | 'activation_pending'
  | 'approved'
  | 'suspended'
  | 'reactivated'
  | 'revoked'
  | 'removed'
  | 'left';

/** The dispatcher behind an action; absent when the driver acted from the app. */
export interface Actor {
  userId: string;
  name: string;
}

export async function audit(
  db: AppDb,
  entry: {
    businessId: string;
    courierId: string;
    action: AuditAction;
    at: number;
    actor?: Actor;
    detail?: string;
    codeHash?: string;
  },
): Promise<void> {
  await db.insert(courierAudit).values({
    id: newId(),
    businessId: entry.businessId,
    courierId: entry.courierId,
    action: entry.action,
    actorUserId: entry.actor?.userId ?? null,
    actorName: entry.actor?.name ?? '',
    at: entry.at,
    detail: entry.detail ?? '',
    codeHash: entry.codeHash ?? null,
  });
}

/** True when this code already activated a device. */
export async function codeWasUsed(db: AppDb, codeHash: string): Promise<boolean> {
  const row = await db
    .select({ id: courierAudit.id })
    .from(courierAudit)
    .where(eq(courierAudit.codeHash, codeHash))
    .get();
  return row !== undefined;
}

export async function courierHistory(db: AppDb, businessId: string, courierId: string) {
  return db
    .select({
      id: courierAudit.id,
      action: courierAudit.action,
      actorName: courierAudit.actorName,
      at: courierAudit.at,
      detail: courierAudit.detail,
    })
    .from(courierAudit)
    .where(and(eq(courierAudit.businessId, businessId), eq(courierAudit.courierId, courierId)))
    .orderBy(desc(courierAudit.at))
    .limit(100)
    .all();
}
