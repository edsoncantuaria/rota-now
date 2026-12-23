/* The dispatcher's own zones: drawn on the map or imported; visible to that business only. */
import { and, desc, eq } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { riskZones } from '../db/schema';
import { newId } from '../lib/crypto';
import { levelScores, type ImportedShape, type ManualLevel } from './providers/manual-draw';
import { bboxOfGeometry, type BBox } from './geo';
import { simplifyGeometry } from './providers/data-rio';
import { baselineForRequest } from './baseline';
import { keepDemoEventsLive } from './demo-events';
import { evaluateZones } from './evaluate';
import { recentDetourPoints } from './detours';
import { toZone, zoneStatement, runBatched, activeEvents, zonesIn } from './store';
import type { Env } from '../env';
import type { LngLat, MultiPolygon, ScoredZone, ZoneRecord } from './types';

/** Above this span favelas are smaller than a pixel and are left out. */
const DETAIL_SPAN_DEG = 2;
/** Meters an outline may lose for each degree shown: about a screen pixel. */
const SIMPLIFY_M_PER_DEG = { cisp: 60, favela: 20 };
const MIN_SIMPLIFY_M = 8;

/** Five decimals are about a meter, finer than any tolerance above. */
const toMeter = (geometry: MultiPolygon): MultiPolygon =>
  geometry.map((polygon) =>
    polygon.map((ring) =>
      ring.map(([lng, lat]): LngLat => [Math.round(lng * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5]),
    ),
  );

const simplified = new WeakMap<MultiPolygon, Map<number, MultiPolygon>>();

/** Public outlines are the same objects from request to request, so each is reduced once. */
function outline(geometry: MultiPolygon, toleranceM: number): MultiPolygon {
  const known = simplified.get(geometry) ?? new Map<number, MultiPolygon>();
  simplified.set(geometry, known);
  const hit = known.get(toleranceM) ?? toMeter(simplifyGeometry(geometry, toleranceM));
  known.set(toleranceM, hit);
  return hit;
}

/**
 * Lighter public outlines for the map, finer as the view gets closer. Scores are computed
 * before anything is dropped; hand-drawn zones and live events go out as they are.
 */
function forSpan(zones: ScoredZone[], spanDeg: number): ScoredZone[] {
  const shown = spanDeg <= DETAIL_SPAN_DEG ? zones : zones.filter((z) => z.kind !== 'favela');
  return shown.map((z) => {
    if (z.kind !== 'cisp' && z.kind !== 'favela') return z;
    // Steps of 5 m keep the cache of reduced outlines small while the user zooms.
    const tolerance = Math.max(
      MIN_SIMPLIFY_M,
      Math.round((spanDeg * SIMPLIFY_M_PER_DEG[z.kind]) / 5) * 5,
    );
    return { ...z, geometry: outline(z.geometry, tolerance) };
  });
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
export async function scoredArea(
  db: AppDb,
  env: Env,
  businessId: string,
  box: BBox,
  now: number,
  defer: (work: Promise<unknown>) => void,
) {
  await baselineForRequest(db, env, now, defer);
  await keepDemoEventsLive(db, env, now);
  const [zones, events, detours] = await Promise.all([
    zonesIn(db, env.DB ?? env.DEMO_DB, businessId, box, now),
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
