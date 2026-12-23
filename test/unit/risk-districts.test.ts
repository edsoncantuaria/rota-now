import { describe, expect, it } from 'vitest';
import { baseline, baselineZones } from '../../src/risk/baseline';
import { evaluateZones } from '../../src/risk/evaluate';
import { weightedVolume, type CispCounts } from '../../src/risk/providers/isp-dados';
import type { ZoneRecord } from '../../src/risk/types';
import { mapZones } from '../../web/src/risk/bands';
import type { RiskZone } from '../../web/src/risk/types';

/** A weekday at 13h in Rio, the lightest hour weight of the day. */
const NOON = Date.parse('2026-12-23T16:00:00Z');

const district = (cisp: number) => baseline.districts.find((d) => d.cisp === cisp)!;
const volume = (cisp: number) => weightedVolume(district(cisp).counts as unknown as CispCounts);

const stored = baselineZones({}).map(
  (zone, i) => ({ ...zone, id: String(i) }) as unknown as ZoneRecord,
);
const scored = evaluateZones(stored, [], [], NOON, NOON);
const zoneOf = (cisp: number) => scored.find((z) => z.name.startsWith(`CISP ${cisp} ·`))!;

describe('districts outside the capital', () => {
  it.each([
    ['Nova Iguaçu', 52],
    ['Nova Iguaçu', 56],
    ['Nova Iguaçu', 58],
    ['Belford Roxo', 54],
    ['Duque de Caxias', 59],
    ['São João de Meriti', 64],
  ])('%s (CISP %i) carries its records', (name, cisp) => {
    expect(district(cisp).municipalityName).toContain(name);
    expect(district(cisp).score).toBeGreaterThan(0.7);
    expect(zoneOf(cisp).band).toBe('attention');
  });

  it('keeps Queimados in proportion, not at zero', () => {
    expect(district(55).score).toBeGreaterThan(0.5);
    expect(district(55).score).toBeLessThan(district(54).score);
    expect(volume(55)).toBeLessThan(volume(54));
  });

  it('gives a score between 0 and 1 to every one of the 137 districts', () => {
    const districts = scored.filter((z) => z.kind === 'cisp');
    expect(districts).toHaveLength(137);
    for (const d of baseline.districts) {
      expect(d.score).toBeGreaterThanOrEqual(0);
      expect(d.score).toBeLessThanOrEqual(1);
    }
  });

  it('draws the districts with no alert, faintly, and leaves other quiet areas out', () => {
    const zones = scored.map((z) => ({
      ...z,
      geometry: { type: 'MultiPolygon', coordinates: [] },
    }));
    const drawn = mapZones(zones as unknown as RiskZone[], (key) => key);
    const districts = new Set(scored.filter((z) => z.kind === 'cisp').map((z) => z.id));
    expect(drawn.filter((z) => districts.has(z.id))).toHaveLength(137);
    expect(drawn.some((z) => z.quiet)).toBe(true);
    expect(drawn.every((z) => !z.quiet || districts.has(z.id))).toBe(true);
  });
});
