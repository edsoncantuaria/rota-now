import { describe, expect, it } from 'vitest';
import { evaluateZones, recurrenceSpots } from '../../src/risk/evaluate';
import { circleRing } from '../../src/risk/geo';
import {
  bandOf,
  baseScore,
  combine,
  dynamicScore,
  eventValue,
  multiplierOf,
  timeFactor,
} from '../../src/risk/score';
import { suggestOutside } from '../../src/risk/route';
import { hourlyFactor, trafficProvider } from '../../src/risk/traffic';
import type { EventRecord, ZoneRecord } from '../../src/risk/types';

const HOUR = 3_600_000;
/** Wednesday 2026-12-23 13:00 in São Paulo: commercial hours, factor 0.8. */
const NOON = Date.parse('2026-12-23T16:00:00Z');

const square = (lng: number, lat: number, d: number): [number, number][] => [
  [lng - d, lat - d],
  [lng + d, lat - d],
  [lng + d, lat + d],
  [lng - d, lat + d],
  [lng - d, lat - d],
];

const zone = (over: Partial<ZoneRecord> = {}): ZoneRecord => ({
  id: 'z1',
  externalRef: 'z1',
  provider: 'datario',
  businessId: null,
  kind: 'favela',
  name: 'Zone',
  uf: 'RJ',
  geometry: [[square(-43.2, -22.9, 0.01)]],
  structural: 0.6,
  historical: 1,
  ...over,
});

const event = (over: Partial<EventRecord> = {}): EventRecord => ({
  id: 'e1',
  externalRef: 'e1',
  provider: 'driver',
  businessId: 'b1',
  category: 'barricade',
  severity: 0.9,
  lat: -22.9,
  lng: -43.2,
  radiusM: 120,
  occurredAt: NOON,
  expiresAt: NOON + 6 * HOUR,
  confirmed: true,
  ...over,
});

describe('risk score', () => {
  it('weighs structure and history and never blocks on static data', () => {
    expect(baseScore(0.6, 0)).toBeCloseTo(0.27);
    expect(baseScore(0.6, 1)).toBeCloseTo(0.82);
    expect(baseScore(1, 1)).toBe(0.85);
    expect(bandOf(baseScore(1, 1))).toBe('high');
  });

  it('decays events with tau = TTL / 2 and drops them at expiry', () => {
    const e = { severity: 0.8, occurredAt: NOON, expiresAt: NOON + 4 * HOUR };
    expect(eventValue(e, NOON)).toBeCloseTo(0.8);
    expect(eventValue(e, NOON + 2 * HOUR)).toBeCloseTo(0.8 / Math.E);
    expect(eventValue(e, NOON + 4 * HOUR)).toBe(0);
    expect(dynamicScore([e, e], NOON)).toBeCloseTo(1 - 0.2 * 0.2);
    expect(combine(0.5, 0.5)).toBeCloseTo(0.75);
  });

  it('maps the four bands to their cost multipliers', () => {
    expect([bandOf(0.3), bandOf(0.31), bandOf(0.6), bandOf(0.61), bandOf(0.85)]).toEqual([
      'free',
      'attention',
      'attention',
      'high',
      'high',
    ]);
    expect(bandOf(0.86)).toBe('critical');
    expect(multiplierOf(0.2)).toBe(1);
    expect(multiplierOf(0.31)).toBeCloseTo(2.5);
    expect(multiplierOf(0.6)).toBeCloseTo(5);
    expect(multiplierOf(0.61)).toBeCloseTo(10);
    expect(multiplierOf(0.85)).toBeCloseTo(20);
  });

  it('weighs history by the hour and the weekend in São Paulo time', () => {
    expect(timeFactor(NOON)).toBeCloseTo(0.8);
    expect(timeFactor(Date.parse('2026-12-23T05:00:00Z'))).toBeCloseTo(1.25); // 02:00
    expect(timeFactor(Date.parse('2026-12-23T11:00:00Z'))).toBeCloseTo(0.9); // 08:00
    expect(timeFactor(Date.parse('2026-12-23T22:00:00Z'))).toBeCloseTo(1.0); // 19:00
    expect(timeFactor(Date.parse('2026-12-24T01:30:00Z'))).toBeCloseTo(1.15); // 22:30
    expect(timeFactor(Date.parse('2026-12-26T16:00:00Z'))).toBeCloseTo(0.84); // Saturday
  });

  it('labels traffic as an hourly estimate, also when an unknown provider is configured', async () => {
    expect(hourlyFactor(Date.parse('2026-12-23T21:00:00Z'))).toBe(1.55);
    const { provider, warning } = trafficProvider({ TRAFFIC_PROVIDER: 'acme' });
    expect(warning).toBe('traffic_provider_unsupported');
    expect(await provider.estimate(NOON)).toMatchObject({ source: 'hourly_model' });
  });
});

describe('zone evaluation', () => {
  it('scores an event as its own polygon on top of the static level of the spot', () => {
    const [stored, live] = evaluateZones([zone()], [event()], [], NOON, NOON);
    expect(stored).toMatchObject({ kind: 'favela', components: { dynamic: 0 } });
    expect(stored!.band).not.toBe('critical');
    expect(live).toMatchObject({ kind: 'event', band: 'critical', blocked: true });
    expect(live!.components.structural).toBe(0.6);
  });

  it('does not let one unconfirmed report block the street', () => {
    const report = event({ confirmed: false, severity: 0.8 });
    const live = evaluateZones([zone()], [report], [], NOON, NOON)[1]!;
    expect(live.score).toBe(0.85);
    expect(live.blocked).toBe(false);
  });

  it('forgets expired events', () => {
    const late = NOON + 7 * HOUR;
    expect(evaluateZones([], [event()], [], late, late)).toEqual([]);
  });

  it('honours a manual block at any hour', () => {
    const [manual] = evaluateZones(
      [zone({ kind: 'manual', manualBlock: true, structural: 1, historical: 0.6 })],
      [],
      [],
      NOON,
      NOON,
    );
    expect(manual).toMatchObject({ score: 1, blocked: true });
  });

  it('adds recurrence only when three different drivers reported the same spot', () => {
    const at = { lat: -22.9, lng: -43.2 };
    const one = [1, 2, 3, 4].map(() => ({ courierId: 'a', ...at }));
    expect(recurrenceSpots(one)).toHaveLength(0);
    const three = ['a', 'b', 'c'].map((courierId) => ({ courierId, ...at }));
    expect(recurrenceSpots(three)).toHaveLength(1);
    const before = evaluateZones([zone({ historical: 0.5 })], [], [], NOON, NOON)[0]!;
    const after = evaluateZones([zone({ historical: 0.5 })], [], three, NOON, NOON)[0]!;
    expect(after.components.historical - before.components.historical).toBeCloseTo(0.1);
  });

  it('suggests a pickup point outside the critical zone that holds the stop', () => {
    const zones = evaluateZones([zone({ kind: 'manual', manualBlock: true })], [], [], NOON, NOON);
    const inside: [number, number] = [-43.192, -22.9];
    const point = suggestOutside(inside, zones)!;
    expect(point.lng).toBeGreaterThan(-43.19);
    expect(point.lng).toBeLessThan(-43.188);
    expect(suggestOutside([-43.1, -22.9], zones)).toBeNull();
    expect(circleRing(-43.2, -22.9, 100)).toHaveLength(25);
  });
});
