/* Anti-fraud over courier positions, check-ins and deliveries: opens and closes signals,
 * raises one `gps_fraud` alert per opened signal and tells whether a delivery is blocked. */
import { and, desc, eq, inArray, isNull, lte } from 'drizzle-orm';
import {
  checkIp,
  impossibleJump,
  MAX_SPEED_KMH,
  type GpsFix,
  type GpsSignal,
  type IpGeo,
} from '../domain/gps';
import type { AppDb } from '../db/client';
import { alerts, courierTrackPoints, couriers, gpsSignals } from '../db/schema';
import type { Env } from '../env';
import { newId } from '../lib/crypto';
import { MINUTE } from '../lib/time';
import { notify } from '../live/notify';
import { createAlert } from './alerts';

/** A speed jump is an instant: the flag stays visible for this long after the last one. */
export const SPEED_FLAG_TTL = 30 * MINUTE;

export type GpsSource = 'position' | 'checkin' | 'delivery';

export interface GpsEvidence {
  isMocked?: boolean | undefined;
  accuracyM?: number | undefined;
}

export interface GpsContext {
  db: AppDb;
  env: Env;
  businessId: string;
  courierId: string;
  ip: IpGeo | null;
  now: number;
}

const openRows = (db: AppDb, businessId: string, courierId?: string) =>
  db
    .select()
    .from(gpsSignals)
    .where(
      and(
        eq(gpsSignals.businessId, businessId),
        isNull(gpsSignals.resolvedAt),
        ...(courierId ? [eq(gpsSignals.courierId, courierId)] : []),
      ),
    )
    .all();

const current = (row: { signal: string; lastAt: number }, now: number): boolean =>
  row.signal !== 'impossible_speed' || now - row.lastAt <= SPEED_FLAG_TTL;

/** Signals currently shown for every courier of a business. */
export async function gpsFlags(
  db: AppDb,
  businessId: string,
  now: number,
): Promise<Map<string, GpsSignal[]>> {
  const flags = new Map<string, GpsSignal[]>();
  for (const row of await openRows(db, businessId)) {
    if (!current(row, now)) continue;
    flags.set(row.courierId, [...(flags.get(row.courierId) ?? []), row.signal as GpsSignal]);
  }
  return flags;
}

async function raise(
  ctx: GpsContext,
  signal: GpsSignal,
  source: GpsSource,
  data: Record<string, unknown>,
): Promise<void> {
  const { db, env, businessId, courierId, now } = ctx;
  const open = (await openRows(db, businessId, courierId)).find((row) => row.signal === signal);
  if (open && current(open, now)) {
    await db
      .update(gpsSignals)
      .set({ lastAt: now, hits: open.hits + 1, source, data: JSON.stringify(data) })
      .where(eq(gpsSignals.id, open.id));
    return;
  }
  if (open) await close(ctx, [signal]);
  const id = newId();
  await db.insert(gpsSignals).values({
    id,
    businessId,
    courierId,
    signal,
    source,
    firstAt: now,
    lastAt: now,
    data: JSON.stringify(data),
  });
  const courier = await db
    .select({ name: couriers.name })
    .from(couriers)
    .where(eq(couriers.id, courierId))
    .get();
  await createAlert(
    db,
    env,
    businessId,
    {
      courierId,
      type: 'gps_fraud',
      severity: 'critical',
      message: `GPS signal ${signal} for ${courier?.name ?? courierId}`,
      data: { ...data, signal, courierName: courier?.name ?? '' },
      dedupeKey: `gps_fraud:${courierId}:${signal}:${id}`,
    },
    now,
  );
  await notify(env, businessId, { type: 'courier', courierId });
}

/** Closes the signals that a clean fix disproved, together with their alerts. */
async function close(ctx: GpsContext, signals: GpsSignal[]): Promise<void> {
  const { db, env, businessId, courierId, now } = ctx;
  const rows = (await openRows(db, businessId, courierId)).filter((row) =>
    signals.includes(row.signal as GpsSignal),
  );
  if (rows.length === 0) return;
  await db
    .update(gpsSignals)
    .set({ resolvedAt: now })
    .where(
      inArray(
        gpsSignals.id,
        rows.map((row) => row.id),
      ),
    );
  await db
    .update(alerts)
    .set({ status: 'resolved', resolvedAt: now, updatedAt: now })
    .where(
      and(
        eq(alerts.businessId, businessId),
        inArray(
          alerts.dedupeKey,
          rows.map((row) => `gps_fraud:${courierId}:${row.signal}:${row.id}`),
        ),
      ),
    );
  await notify(env, businessId, { type: 'courier', courierId });
}

/**
 * Judges one fix (or a batch ordered by device time). Must run before the batch is stored,
 * so the previous track point is really the previous one. Returns true when the newest fix
 * came from a mocked location provider.
 */
export async function inspectFixes(
  ctx: GpsContext,
  fixes: readonly (GpsFix & GpsEvidence)[],
  source: GpsSource,
): Promise<{ mocked: boolean }> {
  const ordered = [...fixes].sort((a, b) => a.at - b.at);
  const first = ordered[0];
  const newest = ordered.at(-1);
  if (!first || !newest) return { mocked: false };
  const where = { lat: newest.lat, lng: newest.lng, at: newest.at };

  if (newest.isMocked === true) await raise(ctx, 'mock_gps', source, where);
  else await close(ctx, ['mock_gps']);

  const ip = checkIp(newest, ctx.ip, ctx.now);
  if (ip?.mismatch)
    await raise(ctx, 'ip_mismatch', source, {
      ...where,
      distanceKm: Math.round(ip.distanceM / 1000),
      ipCountry: ip.country,
      ipCity: ip.city,
    });
  else if (ip) await close(ctx, ['ip_mismatch']);

  const previous = await ctx.db
    .select({
      lat: courierTrackPoints.lat,
      lng: courierTrackPoints.lng,
      at: courierTrackPoints.at,
      accuracyM: courierTrackPoints.accuracy,
    })
    .from(courierTrackPoints)
    .where(
      and(eq(courierTrackPoints.courierId, ctx.courierId), lte(courierTrackPoints.at, first.at)),
    )
    .orderBy(desc(courierTrackPoints.at))
    .limit(1)
    .get();
  const jump = impossibleJump([
    ...(previous ? [{ ...previous, accuracyM: previous.accuracyM ?? undefined }] : []),
    ...ordered,
  ]);
  const reported = Math.round(Math.max(...ordered.map((f) => f.speedMps ?? 0)) * 3.6);
  if (jump || reported > MAX_SPEED_KMH)
    await raise(ctx, 'impossible_speed', source, {
      ...where,
      kmh: jump?.kmh ?? reported,
      distanceKm: jump ? Math.round(jump.distanceM / 100) / 10 : 0,
    });
  return { mocked: newest.isMocked === true };
}

/** A check-in or delivery attempt may carry only the device's own word about mocking. */
export async function inspectCheckin(
  ctx: GpsContext,
  input: GpsEvidence & { lat?: number | undefined; lng?: number | undefined; at?: number },
  source: GpsSource,
): Promise<void> {
  const at = input.at ?? ctx.now;
  if (input.lat !== undefined && input.lng !== undefined)
    await inspectFixes(ctx, [{ ...input, lat: input.lat, lng: input.lng, at }], source);
  else if (input.isMocked === true) await raise(ctx, 'mock_gps', source, { at });
}

/** Delivery cannot be confirmed while the device reports, or last reported, a mocked location. */
export async function deliveryBlocked(
  ctx: GpsContext,
  input: GpsEvidence & { lat?: number | undefined; lng?: number | undefined; at?: number },
): Promise<boolean> {
  await inspectCheckin(ctx, input, 'delivery');
  if (input.isMocked === true) return true;
  const open = await openRows(ctx.db, ctx.businessId, ctx.courierId);
  return open.some((row) => row.signal === 'mock_gps');
}
