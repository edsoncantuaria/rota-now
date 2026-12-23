import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../../src/env';
import { detourEvent } from '../../src/risk/providers/driver-detour';
import { favelaQuery, parseFavelas } from '../../src/risk/providers/data-rio';
import { fogoCruzado, forgetToken, parseOccurrences } from '../../src/risk/providers/fogo-cruzado';
import {
  concentrationScores,
  decodeLatin1,
  districtScores,
  parseIspCsv,
} from '../../src/risk/providers/isp-dados';
import { parseShapes } from '../../src/risk/providers/manual-draw';

import { brasiliaStamp } from '../helpers/risk-doubles';

const NOW = Date.parse('2026-12-23T16:00:00Z');

/** Columns and quoting as published: ';' separated, text in quotes, latin-1. */
const ISP = [
  '"cisp";"mes";"ano";"mes_ano";"mcirc";"hom_doloso";"roubo_transeunte";"roubo_veiculo";"roubo_carga"',
  '1;11;2026;"2026m11";3304557;1;10;5;2',
  '1;10;2026;"2026m10";3304557;0;10;5;2',
  '1;11;2025;"2025m11";3304557;99;99;99;99',
  '4;11;2026;"2026m11";3304557;0;4;1;0',
].join('\r\n');

describe('ISP-RJ CSV', () => {
  it('sums the last twelve months per district and ignores older rows', () => {
    const summary = parseIspCsv(ISP);
    expect(summary).toMatchObject({ from: '2025-12', to: '2026-11' });
    expect(summary.byCisp.get(1)?.counts).toEqual({
      roubo_carga: 4,
      roubo_veiculo: 10,
      roubo_transeunte: 20,
      hom_doloso: 1,
    });
  });

  it('does not flatten a large district that holds more records', () => {
    const summary = parseIspCsv(ISP);
    const areas = new Map([
      [1, 500],
      [4, 1],
    ]);
    // 1 has more records, 4 has more per km²: each leads one of the two ranks.
    expect([...districtScores(summary.byCisp, areas).values()]).toEqual([0.5, 0.5]);
    expect(concentrationScores(summary.byCisp, areas).get(1)).toBeLessThan(0.05);
  });

  it('normalizes the index per km² to the 95th percentile', () => {
    const scores = concentrationScores(
      parseIspCsv(ISP).byCisp,
      new Map([
        [1, 2],
        [4, 2],
      ]),
    );
    expect(scores.get(1)).toBe(1);
    expect(scores.get(4)).toBeCloseTo(6 / 53, 2);
  });

  it('keeps the columns in place when a district lists several municipalities', () => {
    const summary = parseIspCsv(
      [
        '"cisp";"mes";"ano";"munic";"mcirc";"hom_doloso";"roubo_transeunte";"roubo_veiculo";"roubo_carga"',
        '96;11;2026;"Miguel Pereira;Paty dos Alferes";9999999;1;10;5;2',
      ].join('\n'),
    );
    expect(summary.byCisp.get(96)).toMatchObject({
      municipality: '9999999',
      municipalityNames: ['Miguel Pereira', 'Paty dos Alferes'],
      counts: { hom_doloso: 1, roubo_transeunte: 10, roubo_veiculo: 5, roubo_carga: 2 },
    });
  });

  it('decodes latin-1 bytes and refuses a file without the expected columns', () => {
    expect(decodeLatin1(new Uint8Array([0x53, 0xe3, 0x6f]))).toBe('São');
    expect(() => parseIspCsv('"a";"b"\n1;2')).toThrow(/column/);
  });
});

describe('Data.Rio GeoJSON', () => {
  const feature = (code: string, lng: number) => ({
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [lng, -22.9],
          [lng + 0.002, -22.9],
          [lng + 0.002, -22.898],
          [lng, -22.9],
        ],
      ],
    },
    properties: { nome: ' Nova ', bairro: 'Penha', complexo: 'Isolada', cod_favela: code },
  });

  it('keeps the favelas of the cut and reads code, name and neighbourhood', () => {
    const found = parseFavelas({ features: [feature('12', -43.2), feature('13', -44.5)] });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ code: '12', name: 'Nova', district: 'Penha' });
    expect(favelaQuery('https://x/query', 1000)).toContain(
      'outSR=4326&f=geojson&resultOffset=1000',
    );
    expect(() => parseFavelas({ error: 'x' })).toThrow();
  });
});

describe('Fogo Cruzado v2', () => {
  const occurrence = {
    id: 'oc-1',
    latitude: '-22.9012',
    longitude: '-43.2011',
    date: brasiliaStamp(NOW - 3_600_000),
    policeAction: true,
    neighborhood: { name: 'Penha' },
    victims: [{ name: 'private' }],
    contextInfo: { mainReason: { name: 'Operação policial' } },
  };

  it('turns occurrences into events without keeping victim data', () => {
    const [event] = parseOccurrences({ data: [occurrence] }, NOW);
    expect(event).toMatchObject({ lat: -22.9012, severity: 0.95, radiusM: 400, confirmed: true });
    expect(JSON.stringify(event)).not.toContain('private');
    const old = { ...occurrence, date: brasiliaStamp(NOW - 5 * 3_600_000) };
    expect(parseOccurrences({ data: [old] }, NOW)).toEqual([]);
  });

  it('stays off without credentials', () => {
    expect(fogoCruzado.status({} as Env)).toEqual({
      enabled: false,
      reason: 'missing_credentials',
    });
  });

  it('discovers the state id, and renews the session after a 401', async () => {
    forgetToken();
    let logins = 0;
    let rejected = false;
    const fake = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      if (url.endsWith('/auth/login'))
        return json({ data: { accessToken: `t${++logins}`, expiresIn: 3600 } });
      if (url.endsWith('/states')) return json({ data: [{ id: 'rj', name: 'Rio de Janeiro' }] });
      if (url.endsWith('/auth/refresh')) return json({}, 401);
      if (!rejected) {
        rejected = true;
        return json({}, 401);
      }
      expect(url).toContain('idState=rj');
      return json({ pageMeta: { hasNextPage: false }, data: [occurrence] });
    });
    const events = await fogoCruzado.fetchEvents!({
      env: { FOGO_CRUZADO_EMAIL: 'a@b.c', FOGO_CRUZADO_PASSWORD: 'x' } as Env,
      fetch: fake as unknown as typeof fetch,
      now: NOW,
      zones: async () => [],
    });
    expect(events).toHaveLength(1);
    expect(logins).toBe(2);
  });
});

describe('manual and driver adapters', () => {
  it('reads GeoJSON and KML and rejects what is not a polygon', () => {
    const kml = `<kml><Placemark><name>Area A</name><Polygon><outerBoundaryIs><LinearRing>
      <coordinates>-43.2,-22.9 -43.19,-22.9 -43.19,-22.89 -43.2,-22.9</coordinates>
      </LinearRing></outerBoundaryIs></Polygon></Placemark></kml>`;
    expect(parseShapes('kml', kml)[0]).toMatchObject({ name: 'Area A' });
    expect(parseShapes('geojson', '{"type":"Point","coordinates":[1,2]}')).toEqual([]);
    expect(parseShapes('geojson', 'not json')).toEqual([]);
  });

  it('caps a single unconfirmed report and lets two drivers confirm it', () => {
    const report = {
      courierId: 'c',
      clientId: 'k',
      category: 'danger',
      reason: 'shooting_police',
      lat: -22.9,
      lng: -43.2,
      at: NOW,
    };
    expect(detourEvent(report, 1)).toMatchObject({ severity: 0.8, confirmed: false });
    expect(detourEvent(report, 2)).toMatchObject({
      severity: 0.95,
      confirmed: true,
      expiresAt: NOW + 4 * 3_600_000,
    });
    expect(detourEvent({ ...report, reason: 'gate_hours' }, 1)).toBeNull();
  });
});
