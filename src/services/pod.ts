import { and, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { CODE_ATTEMPTS, canDo, type StoredStatus } from '../domain/orders';
import type { podInput } from '../domain/validation';
import type { AppDb } from '../db/client';
import { orders, pods, positions, stores } from '../db/schema';
import type { Env } from '../env';
import {
  PHOTO_MAX_BYTES,
  base64ToBytes,
  bytesToBase64,
  sniffPhoto,
  type PhotoType,
} from '../lib/photo';
import { validatePodSignature } from '../lib/signature';
import { routeLengthM, type LatLng } from '../domain/geo';
import { codeHash, recordEvent } from './orders';
import { routeOf } from './order-dto';

export interface StoredAsset {
  data: string | null;
  type: string;
  key: string | null;
}

export function validatePodPhoto(input: string): { type: PhotoType; base64: string } | null {
  const trimmed = input.trim();
  let payload = trimmed;
  if (trimmed.startsWith('data:')) {
    const match = /^data:image\/(?:jpeg|png|webp);base64,(.+)$/s.exec(trimmed);
    if (!match) return null;
    payload = match[1] ?? '';
  }
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = base64ToBytes(payload.replace(/\s+/g, ''));
  } catch {
    return null;
  }
  if (bytes.length === 0 || bytes.length > PHOTO_MAX_BYTES) return null;
  const type = sniffPhoto(bytes);
  if (!type) return null;
  return { type, base64: bytesToBase64(bytes) };
}

export async function storePODAsset(
  env: Pick<Env, 'PODS'>,
  key: string,
  type: string,
  base64: string,
): Promise<StoredAsset> {
  if (env.PODS) {
    const bytes = base64ToBytes(base64);
    await env.PODS.put(key, bytes, { httpMetadata: { contentType: type } });
    return { data: null, type, key };
  }
  return { data: base64, type, key: null };
}

export async function readPODAsset(
  env: Pick<Env, 'PODS'>,
  asset: { data: string | null; type: string | null; key: string | null },
): Promise<{ bytes: Uint8Array<ArrayBuffer>; type: string } | null> {
  if (!asset.type) return null;
  if (asset.key && env.PODS) {
    const object = await env.PODS.get(asset.key);
    if (!object) return null;
    return { bytes: new Uint8Array(await object.arrayBuffer()), type: asset.type };
  }
  if (!asset.data) return null;
  return { bytes: base64ToBytes(asset.data), type: asset.type };
}

export type PodResult =
  | { ok: true }
  | {
      ok: false;
      error: 'not_found' | 'invalid_state' | 'locked' | 'invalid_photo' | 'invalid_signature';
    }
  | { ok: false; error: 'wrong_pin'; attemptsLeft: number };

async function trailLength(db: AppDb, orderId: string, route: LatLng[]): Promise<number> {
  const trail = await db
    .select({ lat: positions.lat, lng: positions.lng })
    .from(positions)
    .where(eq(positions.orderId, orderId))
    .orderBy(positions.at)
    .all();
  return Math.round(routeLengthM(trail.length >= 2 ? trail : route));
}

/** Complete proof of delivery: PIN, photo, signature, coordinates, timestamp and receiver. */
export async function submitPod(
  db: AppDb,
  env: Env,
  courierId: string,
  orderId: string,
  input: z.infer<typeof podInput>,
  now: number,
): Promise<PodResult> {
  const order = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.courierId, courierId)))
    .get();
  if (!order) return { ok: false, error: 'not_found' };
  if (!canDo('deliver', order.status as StoredStatus)) return { ok: false, error: 'invalid_state' };
  if (order.codeAttempts >= CODE_ATTEMPTS) return { ok: false, error: 'locked' };

  const photo = validatePodPhoto(input.photo);
  if (!photo) return { ok: false, error: 'invalid_photo' };
  const signature = validatePodSignature(input.signature);
  if (!signature) return { ok: false, error: 'invalid_signature' };

  const pinHash = await codeHash(order.id, input.pin);
  if (pinHash !== order.codeHash) {
    const row = await db
      .update(orders)
      .set({ codeAttempts: sql`${orders.codeAttempts} + 1` })
      .where(and(eq(orders.id, orderId), eq(orders.status, order.status)))
      .returning({ attempts: orders.codeAttempts })
      .get();
    const attempts = row?.attempts ?? CODE_ATTEMPTS;
    if (attempts >= CODE_ATTEMPTS) {
      await recordEvent(db, orderId, 'locked', now, { courierId });
      return { ok: false, error: 'locked' };
    }
    return { ok: false, error: 'wrong_pin', attemptsLeft: CODE_ATTEMPTS - attempts };
  }

  const photoStored = await storePODAsset(
    env,
    `${order.businessId}/${orderId}/pod-photo`,
    photo.type,
    photo.base64,
  );
  const signatureStored = await storePODAsset(
    env,
    `${order.businessId}/${orderId}/pod-signature`,
    signature.type,
    signature.base64,
  );
  const store = await db.select().from(stores).where(eq(stores.id, order.storeId)).get();
  const distanceM = store ? await trailLength(db, orderId, routeOf(order, store)) : null;
  const closed = await db
    .update(orders)
    .set({
      status: 'delivered',
      deliveredAt: now,
      receivedBy: input.receivedBy,
      distanceM,
      version: sql`${orders.version} + 1`,
    })
    .where(
      and(
        eq(orders.id, orderId),
        eq(orders.status, order.status),
        sql`${orders.codeAttempts} < ${CODE_ATTEMPTS}`,
      ),
    )
    .returning({ id: orders.id })
    .get();
  if (!closed) return { ok: false, error: 'invalid_state' };
  await db
    .insert(pods)
    .values({
      orderId,
      businessId: order.businessId,
      courierId,
      receivedBy: input.receivedBy,
      photoData: photoStored.data,
      photoType: photoStored.type,
      photoKey: photoStored.key,
      signatureData: signatureStored.data,
      signatureType: signatureStored.type,
      signatureKey: signatureStored.key,
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      capturedAt: input.capturedAt ?? now,
      createdAt: now,
    })
    .onConflictDoUpdate({
      target: pods.orderId,
      set: {
        receivedBy: input.receivedBy,
        photoData: photoStored.data,
        photoType: photoStored.type,
        photoKey: photoStored.key,
        signatureData: signatureStored.data,
        signatureType: signatureStored.type,
        signatureKey: signatureStored.key,
        lat: input.lat ?? null,
        lng: input.lng ?? null,
        capturedAt: input.capturedAt ?? now,
        createdAt: now,
      },
    });
  await recordEvent(db, orderId, 'pod', now, {
    courierId,
    detail: JSON.stringify({
      receivedBy: input.receivedBy,
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      capturedAt: input.capturedAt ?? now,
    }),
  });
  await recordEvent(db, orderId, 'delivered', now, { courierId, detail: input.receivedBy });
  return { ok: true };
}

export async function podOfOrder(db: AppDb, businessId: string, orderId: string) {
  const row = await db
    .select()
    .from(pods)
    .where(and(eq(pods.orderId, orderId), eq(pods.businessId, businessId)))
    .get();
  return row ?? null;
}

export async function podForCourier(db: AppDb, courierId: string, orderId: string) {
  const row = await db
    .select({
      businessId: orders.businessId,
      status: orders.status,
    })
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.courierId, courierId)))
    .get();
  if (!row) return null;
  return podOfOrder(db, row.businessId, orderId);
}
