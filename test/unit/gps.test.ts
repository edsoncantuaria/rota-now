import { describe, expect, it } from 'vitest';
import { checkIp, impossibleJump, IP_FRESH_MS, type IpGeo } from '../../src/domain/gps';
import { ipGeo } from '../../src/routes/ip-geo';
import type { Env } from '../../src/env';

const rio = { lat: -22.9068, lng: -43.1729 };
const ip = (lat: number, lng: number, country = 'BR', org = 'Fibra Local'): IpGeo => ({
  lat,
  lng,
  country,
  city: 'x',
  org,
});
const NOW = 1_000_000_000;

describe('GPS against the network', () => {
  it('flags a far or foreign IP, tolerating mobile carrier gateways', () => {
    const fix = { ...rio, at: NOW };
    const saoPaulo = [-23.5505, -46.6333] as const;
    expect(checkIp(fix, ip(-22.88, -43.1), NOW)?.mismatch).toBe(false);
    expect(checkIp(fix, ip(...saoPaulo), NOW)?.mismatch).toBe(true);
    expect(checkIp(fix, ip(...saoPaulo, 'BR', 'Claro NXT'), NOW)?.mismatch).toBe(false);
    expect(checkIp(fix, ip(38.72, -9.14, 'PT'), NOW)?.mismatch).toBe(true);
  });

  it('says nothing without IP geolocation or for queued points', () => {
    expect(checkIp({ ...rio, at: NOW }, null, NOW)).toBeNull();
    expect(checkIp({ ...rio, at: NOW - IP_FRESH_MS - 1 }, ip(38.72, -9.14, 'PT'), NOW)).toBeNull();
  });

  it('judges speed by device time and ignores short hops', () => {
    const far = { lat: -22.9068, lng: -43.0729 };
    // About 10 km in one minute.
    expect(
      impossibleJump([
        { ...rio, at: 0 },
        { ...far, at: 60_000 },
      ])?.kmh,
    ).toBeGreaterThan(180);
    // The same points an hour apart, delivered out of order by an offline queue.
    expect(
      impossibleJump([
        { ...far, at: 3_600_000 },
        { ...rio, at: 0 },
      ]),
    ).toBeNull();
    expect(
      impossibleJump([
        { ...rio, at: 0 },
        { lat: -22.9158, lng: -43.1729, at: 1_000 },
      ]),
    ).toBeNull();
  });
});

describe('IP geolocation source', () => {
  const headers: Record<string, string> = { 'x-test-ip-lat': '1', 'x-test-ip-lng': '2' };
  const request = (cf?: object) => ({
    header: (name: string) => headers[name],
    raw: Object.assign(new Request('http://localhost/'), cf ? { cf } : {}),
  });
  const env = (over: Partial<Env>) => ({ APP_URL: 'http://localhost:8787', ...over }) as Env;

  it('honours test headers only on a local, non-demo run that opted in', () => {
    const cf = { latitude: '-22.9', longitude: '-43.2', country: 'BR' };
    expect(ipGeo(request(cf), env({ GEO_TEST_HEADERS: '1' }))?.lat).toBe(1);
    expect(ipGeo(request(cf), env({}))?.lat).toBe(-22.9);
    expect(
      ipGeo(request(cf), env({ GEO_TEST_HEADERS: '1', APP_URL: 'https://app.example.com' }))?.lat,
    ).toBe(-22.9);
    expect(ipGeo(request(cf), env({ GEO_TEST_HEADERS: '1', SEED_DEMO: '1' }))?.lat).toBe(-22.9);
    expect(ipGeo(request(), env({}))).toBeNull();
  });
});
