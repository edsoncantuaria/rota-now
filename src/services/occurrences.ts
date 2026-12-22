import { and, desc, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { canDo, type StoredStatus } from '../domain/orders';
import type { issueInput } from '../domain/validation';
import type { AppDb } from '../db/client';
import { occurrences, orders } from '../db/schema';
import type { Env } from '../env';
import { newId } from '../lib/crypto';
import { recordEvent } from './orders';
import { storePODAsset, validatePodPhoto } from './pod';

export type OccurrenceResult =
  | { ok: true; id: string }
  | {
      ok: false;
      error: 'not_found' | 'invalid_state' | 'invalid_photo';
    };

/** Rich occurrence (reason, note, optional photo) reported by the courier. */
export async function createOccurrence(
  db: AppDb,
  env: Env,
  courierId: string,
  orderId: string,
  input: z.infer<typeof issueInput>,
  now: number,
): Promise<OccurrenceResult> {
  const order = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.courierId, courierId)))
    .get();
  if (!order) return { ok: false, error: 'not_found' };
  if (!canDo('report', order.status as StoredStatus)) return { ok: false, error: 'invalid_state' };
  const reason = input.reason ?? input.kind ?? 'other';
  let photo: { data: string | null; type: string | null; key: string | null } = {
    data: null,
    type: null,
    key: null,
  };
  if (input.photo) {
    const valid = validatePodPhoto(input.photo);
    if (!valid) return { ok: false, error: 'invalid_photo' };
    const id = newId();
    const stored = await storePODAsset(
      env,
      `${order.businessId}/${orderId}/occurrence-${id}`,
      valid.type,
      valid.base64,
    );
    photo = { data: stored.data, type: stored.type, key: stored.key };
  }
  const id = newId();
  await db.insert(occurrences).values({
    id,
    businessId: order.businessId,
    orderId,
    courierId,
    reason,
    note: input.note,
    photoData: photo.data,
    photoType: photo.type,
    photoKey: photo.key,
    lat: input.lat ?? null,
    lng: input.lng ?? null,
    at: now,
  });
  await recordEvent(db, orderId, 'issue', now, {
    courierId,
    detail: input.note ? `${reason}: ${input.note}` : reason,
  });
  return { ok: true, id };
}

export async function listOccurrences(db: AppDb, businessId: string, orderId?: string) {
  const rows = await db
    .select()
    .from(occurrences)
    .where(
      orderId
        ? and(eq(occurrences.businessId, businessId), eq(occurrences.orderId, orderId))
        : eq(occurrences.businessId, businessId),
    )
    .orderBy(desc(occurrences.at))
    .limit(300)
    .all();
  return rows.map((row) => ({
    id: row.id,
    orderId: row.orderId,
    courierId: row.courierId,
    reason: row.reason,
    note: row.note,
    lat: row.lat,
    lng: row.lng,
    at: row.at,
    photoUrl: row.photoType ? `/api/orders/${row.orderId}/occurrences/${row.id}/photo` : null,
  }));
}

export async function occurrenceAsset(
  db: AppDb,
  businessId: string,
  orderId: string,
  occurrenceId: string,
) {
  const row = await db
    .select()
    .from(occurrences)
    .where(
      and(
        eq(occurrences.id, occurrenceId),
        eq(occurrences.orderId, orderId),
        eq(occurrences.businessId, businessId),
      ),
    )
    .get();
  return row ?? null;
}
