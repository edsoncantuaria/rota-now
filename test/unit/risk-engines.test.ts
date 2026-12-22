import { describe, expect, it } from 'vitest';
import type { Env } from '../../src/env';
import { customModel, routeBody } from '../../src/risk/engines/graphhopper';
import {
  MAX_PERIMETER_M,
  MAX_VERTICES,
  decodePolyline6,
  excludePolygons,
  routeBody as valhallaBody,
} from '../../src/risk/engines/valhalla';
import { engineChain } from '../../src/risk/engines';
import { circleRing, perimeterM } from '../../src/risk/geo';
import { bandOf, multiplierOf } from '../../src/risk/score';
import type { LngLat, ScoredZone } from '../../src/risk/types';
import { unreachedStops } from '../../src/risk/route';

const zone = (id: string, score: number, lng = -43.2, radius = 100): ScoredZone => ({
  id,
  name: id,
  source: 'test',
  kind: 'favela',
  score,
  band: bandOf(score),
  multiplier: multiplierOf(score),
  blocked: bandOf(score) === 'critical',
  demo: false,
  components: { structural: 0, historical: 0, dynamic: 0 },
  geometry: [[circleRing(lng, -22.9, radius)]],
});

const points: LngLat[] = [
  [-43.2306, -22.8991],
  [-43.3419, -22.8756],
];

describe('GraphHopper payload', () => {
  const zones = [zone('a', 0.45), zone('b', 0.7), zone('c', 0.95), zone('d', 0.2)];

  it('writes priority as 1 / multiplier, blocks as 0 and chains the strongest first', () => {
    const model = customModel(zones, new Set());
    expect(model.priority.map((p) => Object.keys(p)[0])).toEqual(['if', 'else_if', 'else_if']);
    const values = model.priority.map((p) => Number(p.multiply_by));
    expect(values[0]).toBe(0);
    expect(values).toEqual([...values].sort((x, y) => x - y));
    expect(values.every((v) => v >= 0 && v < 1)).toBe(true);
    const ids = (model.areas.features as { id: string }[]).map((f) => f.id);
    expect(ids.every((id) => /^[A-Za-z0-9_]+$/.test(id))).toBe(true);
    expect(model.priority[0]).toMatchObject({ if: `in_${ids[0]}` });
  });

  it('relaxes a blocked zone that holds a stop instead of blocking it', () => {
    const model = customModel(zones, new Set(['c']));
    expect(model.priority.map((p) => p.multiply_by)).not.toContain('0');
  });

  it('asks for flexible mode with plain coordinates', () => {
    const body = routeBody({} as Env, points, 'moto', customModel(zones, new Set()));
    expect(body).toMatchObject({ profile: 'car', points, 'ch.disable': true });
    expect(body).toHaveProperty('custom_model.areas.type', 'FeatureCollection');
    expect(routeBody({} as Env, points, 'truck')).not.toHaveProperty('custom_model');
  });
});

describe('Valhalla payload', () => {
  it('sends only blocked zones and stays inside the server limits', () => {
    const many = Array.from({ length: 30 }, (_, i) => zone(`c${i}`, 0.95, -43.3 + i * 0.003, 90));
    const { polygons, skipped } = excludePolygons(
      [...many, zone('attention', 0.5)],
      new Set(),
      points,
    );
    expect(polygons.reduce((sum, ring) => sum + perimeterM(ring), 0)).toBeLessThanOrEqual(
      MAX_PERIMETER_M,
    );
    expect(polygons.reduce((sum, ring) => sum + ring.length, 0)).toBeLessThanOrEqual(MAX_VERTICES);
    expect(polygons.length + skipped.length).toBe(30);
    expect(skipped.length).toBeGreaterThan(0);
    const body = valhallaBody(points, 'truck', polygons);
    expect(body).toMatchObject({
      locations: [{ lat: -22.8991, lon: -43.2306 }, expect.anything()],
      costing: 'truck',
      date_time: { type: 0 },
    });
    expect(body.exclude_polygons).toHaveLength(polygons.length);
  });

  it('decodes six-decimal polylines', () => {
    // (38.5, -120.2) then (40.7, -120.95), encoded with precision 6.
    expect(decodePolyline6('_izlhA~rlgdF_{geC~ywl@')).toEqual([
      [-120.2, 38.5],
      [-120.95, 40.7],
    ]);
  });
});

describe('engine order', () => {
  it('prefers GraphHopper, then Valhalla, and always ends in OSRM', () => {
    const env = { GRAPHHOPPER_URL: 'http://gh', VALHALLA_BASE_URL: 'http://v' } as Env;
    expect(engineChain(env).map((e) => e.id)).toEqual(['graphhopper', 'valhalla', 'osrm']);
    expect(engineChain({} as Env).map((e) => e.id)).toEqual(['osrm']);
  });
});

describe('stops cut off by a blocked area', () => {
  const stops: [number, number][] = [
    [-43.2, -22.9],
    [-43.19, -22.9],
  ];

  it('flags a safe route that ends short of a stop the fastest one reaches', () => {
    expect(unreachedStops(stops, stops, stops)).toEqual([]);
    const short: [number, number][] = [stops[0]!, [-43.193, -22.9]];
    expect(unreachedStops(stops, stops, short)).toEqual([stops[1]]);
  });
});
