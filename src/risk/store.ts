/* D1 storage of zones and events: GeoJSON plus a bounding box; intersection happens here. */
import { and, eq, gt, gte, isNull, lte, or, sql } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { riskEvents, riskZones } from '../db/schema';
import { newId } from '../lib/crypto';
import { bboxIntersects, bboxOfGeometry, type BBox } from './geo';
import { clamp01 } from './score';
import type { EventRecord, MultiPolygon, RiskEventInput, ZoneKind, ZoneRecord } from './types';

type ZoneRow = typeof riskZones.$inferSelect;
type EventRow = typeof riskEvents.$inferSelect;

const parse = <T>(value: string, fallback: T): T => {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};

export const toZone = (row: ZoneRow): ZoneRecord => ({
  id: row.id,
  externalRef: row.externalRef,
  provider: row.provider,
  businessId: row.businessId,
  kind: row.kind as ZoneKind,
  name: row.name,
  uf: row.uf,
  ...(row.ibgeMunicipio ? { ibgeMunicipio: row.ibgeMunicipio } : {}),
  geometry: parse<MultiPolygon>(row.geom, []),
  structural: row.scoreEstrutural,
  historical: row.scoreHistorico,
  manualBlock: row.manualBlock === 1,
  properties: parse<Record<string, unknown>>(row.properties, {}),
});

export const toEvent = (row: EventRow): EventRecord => ({
  id: row.id,
  externalRef: row.externalRef,
  provider: row.provider,
  businessId: row.businessId,
  category: row.category,
  severity: row.severity,
  lat: row.lat,
  lng: row.lng,
  radiusM: row.radiusM,
  occurredAt: row.occurredAt,
  expiresAt: row.expiresAt,
  confirmed: row.confirmed === 1,
  payload: parse<Record<string, unknown>>(row.payload, {}),
});

interface PublicZone extends BBox {
  validTo: number | null;
  zone: ZoneRecord;
}

/** Parsed public zones per database binding. Business zones are never kept here. */
const publicCache = new WeakMap<object, { stamp: string; zones: PublicZone[] }>();

/** One cheap aggregate tells whether the public rows changed since they were parsed. */
async function publicZones(db: AppDb, binding: object | undefined): Promise<PublicZone[]> {
  const mark = await db
    .select({ n: sql<number>`count(*)`, at: sql<number>`max(${riskZones.updatedAt})` })
    .from(riskZones)
    .where(isNull(riskZones.businessId))
    .get();
  const stamp = `${mark?.n}:${mark?.at}`;
  const hit = binding && publicCache.get(binding);
  if (hit && hit.stamp === stamp) return hit.zones;
  const rows = await db.select().from(riskZones).where(isNull(riskZones.businessId)).all();
  const zones = rows.map((row) => ({
    minLng: row.minLng,
    minLat: row.minLat,
    maxLng: row.maxLng,
    maxLat: row.maxLat,
    validTo: row.validTo,
    zone: toZone(row),
  }));
  if (binding) publicCache.set(binding, { stamp, zones });
  return zones;
}

/** `binding` identifies the database, so its public zones are parsed once per isolate. */
export async function zonesIn(
  db: AppDb,
  binding: object | undefined,
  businessId: string | null,
  box: BBox | null,
  now: number,
  limit = 1500,
): Promise<ZoneRecord[]> {
  const ownRows = async () =>
    businessId
      ? db
          .select()
          .from(riskZones)
          .where(
            and(
              eq(riskZones.businessId, businessId),
              or(isNull(riskZones.validTo), gt(riskZones.validTo, now)),
              box ? lte(riskZones.minLng, box.maxLng) : undefined,
              box ? gte(riskZones.maxLng, box.minLng) : undefined,
              box ? lte(riskZones.minLat, box.maxLat) : undefined,
              box ? gte(riskZones.maxLat, box.minLat) : undefined,
            ),
          )
          .all()
      : [];
  const [own, all] = await Promise.all([ownRows(), publicZones(db, binding)]);
  const shared = all
    .filter((z) => (z.validTo === null || z.validTo > now) && (!box || bboxIntersects(z, box)))
    .map((z) => z.zone);
  // The dispatcher's own zones first, so a cap never drops them.
  return [...own.map(toZone), ...shared].slice(0, limit);
}

export async function activeEvents(
  db: AppDb,
  businessId: string | null,
  now: number,
): Promise<EventRecord[]> {
  const rows = await db
    .select()
    .from(riskEvents)
    .where(
      and(
        gt(riskEvents.expiresAt, now),
        businessId
          ? or(isNull(riskEvents.businessId), eq(riskEvents.businessId, businessId))
          : isNull(riskEvents.businessId),
      ),
    )
    .limit(1000)
    .all();
  return rows.map(toEvent);
}

export interface UpsertZone {
  externalRef: string;
  provider: string;
  businessId: string | null;
  kind: ZoneKind;
  name: string;
  uf: string;
  ibgeMunicipio?: string | undefined;
  geometry: MultiPolygon;
  structural: number;
  historical: number;
  manualBlock?: boolean | undefined;
  properties?: Record<string, unknown> | undefined;
}

export function zoneStatement(db: AppDb, zone: UpsertZone, now: number) {
  const box = bboxOfGeometry(zone.geometry);
  const values = {
    uf: zone.uf,
    ibgeMunicipio: zone.ibgeMunicipio ?? null,
    kind: zone.kind,
    name: zone.name,
    geom: JSON.stringify(zone.geometry),
    ...box,
    scoreEstrutural: clamp01(zone.structural),
    scoreHistorico: clamp01(zone.historical),
    manualBlock: zone.manualBlock ? 1 : 0,
    properties: JSON.stringify(zone.properties ?? {}),
    updatedAt: now,
  };
  return db
    .insert(riskZones)
    .values({
      id: newId(),
      externalRef: zone.externalRef,
      provider: zone.provider,
      businessId: zone.businessId,
      validFrom: now,
      createdAt: now,
      ...values,
    })
    .onConflictDoUpdate({ target: [riskZones.provider, riskZones.externalRef], set: values });
}

export function eventStatement(
  db: AppDb,
  provider: string,
  businessId: string | null,
  event: RiskEventInput,
  now: number,
) {
  const values = {
    category: event.category,
    severity: clamp01(event.severity),
    lat: event.lat,
    lng: event.lng,
    radiusM: Math.max(25, Math.min(2000, Math.round(event.radiusM))),
    occurredAt: event.occurredAt,
    expiresAt: event.expiresAt,
    confirmed: event.confirmed ? 1 : 0,
    payload: JSON.stringify(event.payload ?? {}),
  };
  return db
    .insert(riskEvents)
    .values({
      id: newId(),
      provider,
      externalRef: event.externalRef,
      businessId,
      createdAt: now,
      ...values,
    })
    .onConflictDoUpdate({ target: [riskEvents.provider, riskEvents.externalRef], set: values });
}

/** Runs prepared statements in D1-sized batches. */
export async function runBatched(db: AppDb, statements: unknown[]): Promise<void> {
  for (let i = 0; i < statements.length; i += 50) {
    const chunk = statements.slice(i, i + 50) as Parameters<AppDb['batch']>[0][number][];
    await db.batch(chunk as unknown as Parameters<AppDb['batch']>[0]);
  }
}
