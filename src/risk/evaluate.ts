/*
 * Turns stored zones, live events and repeated detours into the polygons of one request.
 * Static zones carry structure and history; each live event is its own small polygon, on top of the
 * static level of the spot, so one barricade never paints a whole police district.
 */
import { pointInGeometry, circleRing, distanceM } from './geo';
import {
  BASE_CEILING,
  RECURRENCE_DRIVERS,
  RECURRENCE_MAX,
  RECURRENCE_RADIUS_M,
  RECURRENCE_STEP,
  bandOf,
  baseScore,
  clamp01,
  combine,
  dynamicScore,
  multiplierOf,
  round3,
  timeFactor,
} from './score';
import type { EventRecord, LngLat, ScoredZone, ZoneRecord } from './types';

export interface DetourPoint {
  courierId: string;
  lat: number;
  lng: number;
}

/** Places where at least three different drivers reported a detour. */
export function recurrenceSpots(detours: readonly DetourPoint[]): LngLat[] {
  const spots: LngLat[] = [];
  for (const detour of detours) {
    const at: LngLat = [detour.lng, detour.lat];
    if (spots.some((spot) => distanceM(spot, at) <= RECURRENCE_RADIUS_M)) continue;
    const drivers = new Set(
      detours
        .filter((other) => distanceM(at, [other.lng, other.lat]) <= RECURRENCE_RADIUS_M)
        .map((other) => other.courierId),
    );
    if (drivers.size >= RECURRENCE_DRIVERS) spots.push(at);
  }
  return spots;
}

const boostFor = (zone: ZoneRecord, spots: readonly LngLat[]): number =>
  Math.min(
    RECURRENCE_MAX,
    spots.filter((spot) => pointInGeometry(spot, zone.geometry)).length * RECURRENCE_STEP,
  );

function scored(
  fields: Pick<ScoredZone, 'id' | 'name' | 'source' | 'kind' | 'geometry' | 'demo'>,
  score: number,
  components: ScoredZone['components'],
): ScoredZone {
  const value = round3(score);
  const band = bandOf(value);
  return {
    ...fields,
    score: value,
    band,
    multiplier: Math.round(multiplierOf(value) * 10) / 10,
    blocked: band === 'critical',
    components: {
      structural: round3(components.structural),
      historical: round3(components.historical),
      dynamic: round3(components.dynamic),
    },
  };
}

export interface StaticLevel {
  structural: number;
  historical: number;
}

/** Structure and history of one stored zone at a given hour, recurrence included. */
export function staticLevel(zone: ZoneRecord, at: number, spots: readonly LngLat[]): StaticLevel {
  // A dispatcher's zone says what it says at any hour; public crime counts are hour-weighted.
  const factor = zone.kind === 'manual' ? 1 : timeFactor(at);
  return {
    structural: zone.structural,
    historical: clamp01(zone.historical * factor + boostFor(zone, spots)),
  };
}

export function evaluateZones(
  zones: readonly ZoneRecord[],
  events: readonly EventRecord[],
  detours: readonly DetourPoint[],
  at: number,
  now: number,
): ScoredZone[] {
  const spots = recurrenceSpots(detours);
  const levels = zones.map((zone) => ({ zone, level: staticLevel(zone, at, spots) }));
  const out: ScoredZone[] = levels.map(({ zone, level }) => {
    const score = zone.manualBlock ? 1 : baseScore(level.structural, level.historical);
    return scored(
      {
        id: zone.id,
        name: zone.name,
        source: zone.provider,
        kind: zone.kind,
        geometry: zone.geometry,
        demo: zone.provider === 'demo',
      },
      score,
      { ...level, dynamic: 0 },
    );
  });
  for (const event of events) {
    const center: LngLat = [event.lng, event.lat];
    const nearby = events.filter(
      (other) => distanceM(center, [other.lng, other.lat]) <= other.radiusM,
    );
    const dynamic = dynamicScore(nearby, Math.max(at, now));
    if (dynamic <= 0) continue;
    let under: StaticLevel = { structural: 0, historical: 0 };
    let base = 0;
    for (const { zone, level } of levels) {
      const value = baseScore(level.structural, level.historical);
      if (value > base && pointInGeometry(center, zone.geometry)) {
        base = value;
        under = level;
      }
    }
    let score = combine(base, dynamic);
    // Blocking needs something confirmed: the provider, a second driver or the dispatcher.
    if (!nearby.some((e) => e.confirmed)) score = Math.min(score, BASE_CEILING);
    out.push(
      scored(
        {
          id: event.id,
          name: event.category,
          source: event.provider,
          kind: 'event',
          geometry: [[circleRing(event.lng, event.lat, event.radiusM)]],
          demo: event.provider === 'demo',
        },
        score,
        { ...under, dynamic },
      ),
    );
  }
  return out;
}
