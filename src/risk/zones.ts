/* The dispatcher's own zones: drawn on the map or imported; visible to that business only. */
import { and, desc, eq } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { riskZones } from '../db/schema';
import { newId } from '../lib/crypto';
import { levelScores, type ImportedShape, type ManualLevel } from './providers/manual-draw';
import { bboxOfGeometry, type BBox } from './geo';
import { ensureBaseline } from './baseline';
import { keepDemoEventsLive } from './demo-events';
import { evaluateZones } from './evaluate';
import { recentDetourPoints } from './detours';
import { toZone, zoneStatement, runBatched, activeEvents, zonesIn } from './store';
import type { Env } from '../env';
import type { ZoneRecord } from './types';

export const levelOf = (zone: ZoneRecord): ManualLevel =>
  zone.manualBlock ? 'block' : zone.historical > 0 ? 'high' : 'attention';

export async function listManualZones(db: AppDb, businessId: string) {
  const rows = await db
    .select()
    .from(riskZones)
    .where(eq(riskZones.businessId, businessId))
    .orderBy(desc(riskZones.createdAt))
    .all();
  return rows.map((row) => {
    const zone = toZone(row);
    return {
      id: zone.id,
      name: zone.name,
      level: levelOf(zone),
      geometry: { type: 'MultiPolygon' as const, coordinates: zone.geometry },
      createdAt: row.createdAt,
    };
  });
}

export async function createManualZones(
  db: AppDb,
  businessId: string,
  shapes: ImportedShape[],
  name: string,
  level: ManualLevel,
  now: number,
): Promise<string[]> {
  const refs = shapes.map(() => newId());
  await runBatched(
    db,
    shapes.map((shape, i) =>
      zoneStatement(
        db,
        {
          externalRef: refs[i]!,
          provider: 'manual',
          businessId,
          kind: 'manual',
          name: shapes.length === 1 ? name || shape.name : shape.name || `${name} ${i + 1}`,
          uf: 'RJ',
          geometry: shape.geometry,
          ...levelScores(level),
        },
        now,
      ),
    ),
  );
  const rows = await db
    .select({ id: riskZones.id, ref: riskZones.externalRef })
    .from(riskZones)
    .where(eq(riskZones.businessId, businessId))
    .all();
  return rows.filter((row) => refs.includes(row.ref)).map((row) => row.id);
}

const own = (businessId: string, id: string) =>
  and(eq(riskZones.id, id), eq(riskZones.businessId, businessId));

export async function updateManualZone(
  db: AppDb,
  businessId: string,
  id: string,
  patch: {
    name?: string | undefined;
    level?: ManualLevel | undefined;
    geometry?: ImportedShape['geometry'] | undefined;
  },
  now: number,
): Promise<boolean> {
  const row = await db.select().from(riskZones).where(own(businessId, id)).get();
  if (!row) return false;
  const scores = patch.level ? levelScores(patch.level) : null;
  await db
    .update(riskZones)
    .set({
      ...(patch.name ? { name: patch.name } : {}),
      ...(scores
        ? {
            scoreEstrutural: scores.structural,
            scoreHistorico: scores.historical,
            manualBlock: scores.manualBlock ? 1 : 0,
          }
        : {}),
      ...(patch.geometry
        ? { geom: JSON.stringify(patch.geometry), ...bboxOfGeometry(patch.geometry) }
        : {}),
      updatedAt: now,
    })
    .where(own(businessId, id));
  return true;
}

export async function removeManualZone(db: AppDb, businessId: string, id: string) {
  const removed = await db
    .delete(riskZones)
    .where(own(businessId, id))
    .returning({ id: riskZones.id })
    .get();
  return !!removed;
}

/** Every zone and live event of an area, scored for this hour: what the map layer draws. */
export async function scoredArea(db: AppDb, env: Env, businessId: string, box: BBox, now: number) {
  await ensureBaseline(db, env, now);
  await keepDemoEventsLive(db, env, now);
  const [zones, events, detours] = await Promise.all([
    zonesIn(db, businessId, box, now),
    activeEvents(db, businessId, now),
    recentDetourPoints(db, businessId, now),
  ]);
  const near = events.filter(
    (e) => e.lng >= box.minLng && e.lng <= box.maxLng && e.lat >= box.minLat && e.lat <= box.maxLat,
  );
  return evaluateZones(zones, near, detours, now, now).map((z) => ({
    ...z,
    geometry: { type: 'MultiPolygon' as const, coordinates: z.geometry },
  }));
}
