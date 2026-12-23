/* House numbers: Google, then Esri, then the OSM services, with answers kept in the database.
 * Every provider is a local double fed with fixtures; nothing leaves the machine. */
import { createServer } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../../src/db/client';
import { geocodeCache } from '../../src/db/schema';
import { spellingVariants } from '../../src/domain/spelling';
import { matchesStreet } from '../../src/domain/street-match';
import { geocodeConfig, searchAddress, type GeoResult } from '../../src/services/geocode';
import { call, createTestApp, signUp, type TestApp } from '../helpers/app';

const seen: string[] = [];
const state = { google: 'ok' as 'ok' | 'quota', arcgis: true, osmStreet: 'Sousa' };

/** The reported address as Esri answered it: the door, on the middle segment of the street. */
const DOOR = { lat: -22.872277, lng: -43.411493 };

function arcgisRows(line: string) {
  const number = /\b(\d+)\b/.exec(line)?.[1];
  if (!state.arcgis || !/Almeida e So?u[sz]a/i.test(line) || number !== '1143') return [];
  return [
    {
      score: 100,
      location: { x: DOOR.lng, y: DOOR.lat },
      attributes: {
        Addr_type: 'PointAddress',
        AddNum: '1143',
        StPreType: 'Rua',
        StName: 'Almeida E Sousa',
        City: 'Rio De Janeiro',
        RegionAbbr: 'RJ',
        Postal: '21745-310',
      },
    },
  ];
}

const GOOGLE_ROW = {
  geometry: { location: { lat: -22.8723, lng: -43.4115 }, location_type: 'ROOFTOP' },
  address_components: [
    { long_name: '1143', short_name: '1143', types: ['street_number'] },
    { long_name: 'Rua Almeida e Sousa', short_name: 'R. Almeida e Sousa', types: ['route'] },
    { long_name: 'Rio de Janeiro', short_name: 'RJ', types: ['administrative_area_level_2'] },
  ],
};

const double = createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://x');
  const query = url.searchParams.get('q') ?? url.searchParams.get('street') ?? '';
  seen.push(`${url.pathname} ${query}`);
  const json = (data: unknown) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(data));
  };
  if (url.pathname.startsWith('/maps/'))
    return json(
      state.google === 'ok'
        ? { status: 'OK', results: [GOOGLE_ROW] }
        : { status: 'OVER_QUERY_LIMIT', results: [] },
    );
  if (url.pathname.startsWith('/arcgis/'))
    return json({ candidates: arcgisRows(url.searchParams.get('SingleLine') ?? '') });
  // The OSM side knows the street only under the spelling in the map data, without numbers.
  const known = query.includes(state.osmStreet);
  if (url.pathname === '/api')
    return json({
      features: known
        ? [
            {
              geometry: { coordinates: [-43.4094457, -22.8782821] },
              properties: { name: 'Rua Almeida e Sousa', city: 'Rio de Janeiro' },
            },
          ]
        : [],
    });
  return json([]);
});

let base = '';
let t: TestApp;
let google: TestApp;
let cookie = '';

beforeAll(async () => {
  await new Promise<void>((done) => double.listen(0, '127.0.0.1', done));
  const address = double.address();
  base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  const env = { GEOCODE_URL: base, GEOCODE_FALLBACK_URL: base, ARCGIS_URL: base };
  t = await createTestApp(env);
  google = await createTestApp({
    ...env,
    GOOGLE_MAPS_API_KEY: 'test-key',
    GOOGLE_GEOCODE_URL: base,
  });
  ({ cookie } = await signUp(t));
});
afterAll(async () => {
  double.close();
  await t.dispose();
  await google.dispose();
});
beforeEach(() => {
  seen.length = 0;
  Object.assign(state, { google: 'ok', arcgis: true, osmStreet: 'Sousa' });
});

const search = async (app: TestApp, session: string, q: string, suggest = false) => {
  const path = `/api/geocode?q=${encodeURIComponent(q)}${suggest ? '&suggest=1' : ''}`;
  const res = await call(app, 'GET', path, { cookie: session });
  expect(res.status).toBe(200);
  return (res.json as unknown as { results: GeoResult[] }).results;
};
const stored = () => getDb(t.env.DB).select().from(geocodeCache).all();

describe('house number first', () => {
  it('pins the door although the map data spells the street another way', async () => {
    const [first] = await search(t, cookie, 'Rua Almeida e Souza, 1143');
    expect(first).toMatchObject({ ...DOOR, number: '1143', precision: 'house', source: 'arcgis' });
    expect(first?.approximate).toBeUndefined();
    // The door was enough: no OSM service was asked.
    expect(seen.every((line) => line.startsWith('/arcgis/'))).toBe(true);
  });

  it('answers the same address again from the database, however it is typed', async () => {
    const before = (await stored()).length;
    // Kept by the search above: the suggestion finds it without any provider.
    const [first] = await search(t, cookie, 'rua  almeida e souza 1143', true);
    expect(first).toMatchObject(DOOR);
    expect(seen).toEqual([]);
    expect((await stored()).length).toBe(before);
  });

  it('suggests the door while the address is typed', async () => {
    const [first] = await search(t, cookie, 'Rua Almeida e Sousa, 1143, Rio de Janeiro', true);
    expect(first).toMatchObject({ precision: 'house', source: 'arcgis' });
  });

  it('falls back to the street, tries the other spelling and does not keep the guess', async () => {
    state.arcgis = false;
    const before = (await stored()).length;
    const [first] = await search(t, cookie, 'Rua Almeida e Souza, 77');
    expect(first).toMatchObject({ approximate: true, precision: 'street', source: 'osm' });
    expect(first?.label).toContain('Rua Almeida e Sousa, 77');
    expect(seen).toContain('/api Rua Almeida e Sousa');
    expect((await stored()).length).toBe(before);
  });

  it('asks Google first when the server has a key', async () => {
    const account = await signUp(google);
    const [first] = await search(google, account.cookie, 'Rua Almeida e Souza, 1143, RJ');
    expect(first).toMatchObject({ precision: 'house', source: 'google', lat: -22.8723 });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain('/maps/api/geocode/json');
    expect(JSON.stringify(first)).not.toContain('test-key');
  });

  it('falls back to Esri when Google refuses', async () => {
    state.google = 'quota';
    const account = await signUp(google);
    const [first] = await search(google, account.cookie, 'R. Almeida e Sousa, 1143, Brasil');
    expect(first).toMatchObject({ precision: 'house', source: 'arcgis' });
  });
});

describe('stored answers', () => {
  it('are read before any provider is called', async () => {
    const hit: GeoResult[] = [{ label: 'Guardada, 1', lat: 1, lng: 2, precision: 'house' }];
    const config = {
      ...geocodeConfig({ GEOCODE_URL: base, ARCGIS_URL: base }),
      store: { read: async () => hit, write: async () => undefined },
    };
    expect(await searchAddress(config, 'Rua Nunca Buscada, 1')).toEqual(hit);
    expect(seen).toEqual([]);
  });

  it('never reaches Esri when another provider address is configured', () => {
    expect(geocodeConfig({ GEOCODE_URL: base }).arcgisUrl).toBe('');
    expect(geocodeConfig({}).arcgisUrl).toBe('https://geocode.arcgis.com');
    expect(geocodeConfig({}).googleKey).toBe('');
  });
});

describe('spelling', () => {
  it('matches both ways of writing a street', () => {
    for (const [typed, found] of [
      ['Rua Almeida e Souza', 'Rua Almeida e Sousa'],
      ['Rua Luiz de Mello', 'Rua Luis de Melo'],
      ['Estrada de Iguassú', 'Estrada de Iguaçu'],
    ] as const)
      expect(matchesStreet(typed, true, { label: found, street: found })).toBe(true);
    expect(matchesStreet('Rua Souza', true, { label: 'Rua Silva', street: 'Rua Silva' })).toBe(
      false,
    );
  });

  it('offers other spellings, one change at a time', () => {
    expect(spellingVariants('Rua Almeida e Souza')).toContain('Rua Almeida e Sousa');
    expect(spellingVariants('Rua Nova')).toEqual([]);
  });
});
