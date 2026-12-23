/* The dispatcher's own zones: drawn on the map or imported; visible to that business only. */
import { and, desc, eq } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { riskZones } from '../db/schema';
import { newId } from '../lib/crypto';
import { levelScores, type ImportedShape, type ManualLevel } from './providers/manual-draw';
import { bboxOfGeometry, type BBox } from './geo';
import { simplifyGeometry } from './providers/data-rio';
import { ensureBaseline } from './baseline';
import { keepDemoEventsLive } from './demo-events';
import { evaluateZones } from './evaluate';
import { recentDetourPoints } from './detours';
import { toZone, zoneStatement, runBatched, activeEvents, zonesIn } from './store';
import type { Env } from '../env';
import type { ScoredZone, ZoneRecord } from './types';

/** Up to this span the answer carries every zone in full detail. */
const DETAIL_SPAN_DEG = 2;
/** District outlines lose about this many meters for each degree shown: under a screen pixel. */
const SIMPLIFY_M_PER_DEG = 60;

/**
 * On a wide view favelas are smaller than a pixel and districts need far fewer vertices, which
 * keeps the answer for the whole state light. Scores are computed before anything is dropped.
 */
function forSpan(zones: ScoredZone[], spanDeg: number): ScoredZone[] {
  if (spanDeg <= DETAIL_SPAN_DEG) return zones;
  return zones
    .filter((z) => z.kind !== 'favela')
    .map((z) =>
      z.kind === 'cisp'
        ? { ...z, geometry: simplifyGeometry(z.geometry, spanDeg * SIMPLIFY_M_PER_DEG) }
        : z,
    );
}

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
  const span = Math.max(box.maxLng - box.minLng, box.maxLat - box.minLat);
  return forSpan(evaluateZones(zones, near, detours, now, now), span).map((z) => ({
    ...z,
    geometry: { type: 'MultiPolygon' as const, coordinates: z.geometry },
  }));
}
