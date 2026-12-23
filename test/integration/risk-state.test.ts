import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDb } from '../../src/db/client';
import { riskSyncState, riskZones } from '../../src/db/schema';
import { baseline, BASELINE_ID, ensureBaseline } from '../../src/risk/baseline';
import { forgetToken, fogoCruzado } from '../../src/risk/providers/fogo-cruzado';
import { syncProviders } from '../../src/risk/sync';
import { call, createTestApp, signUp, type Account, type TestApp } from '../helpers/app';
import { createOsrmDouble } from '../helpers/osrm-double';
import { createFogoDouble, listenLocal } from '../helpers/risk-doubles';

const osrm = createOsrmDouble();
const fogo = createFogoDouble();
let t: TestApp;
let account: Account;

interface Answer {
  coverage: string;
  label: string;
  sources: { liveAreas: string[]; historyOnlyStops: boolean; watchesRoute: boolean };
}

const route = async (stops: [number, number][]) => {
  const res = await call(t, 'POST', '/api/routes/risk', {
    cookie: account.cookie,
    body: { stops: stops.map(([lat, lng]) => ({ lat, lng })), vehicle: 'moto' },
  });
  expect(res.status, res.text).toBe(200);
  return res.json as unknown as Answer;
};

const zonesOf = async (bbox: string) =>
  call(t, 'GET', `/api/risk/zones?bbox=${bbox}`, { cookie: account.cookie });

beforeAll(async () => {
  const port = await osrm.listen();
  const fogoUrl = await listenLocal(fogo.server);
  t = await createTestApp({
    OSRM_BASE_URL: `http://127.0.0.1:${port}`,
    FOGO_CRUZADO_EMAIL: 'a@b.c',
    FOGO_CRUZADO_PASSWORD: 'x',
    FOGOCRUZADO_BASE_URL: fogoUrl,
  });
  account = await signUp(t);
  forgetToken();
  await syncProviders(getDb(t.env.DB), t.env, Date.now(), {
    providers: [fogoCruzado],
    force: true,
  });
});
afterAll(async () => {
  await osrm.close();
  fogo.server.close();
  await t.dispose();
});

describe('routes across the state', () => {
  it.each<[string, [number, number][]]>([
    [
      'capital',
      [
        [-22.9062, -43.1784],
        [-22.9312, -43.1779],
      ],
    ],
    [
      'Baixada',
      [
        [-22.7161, -43.5553],
        [-22.7192, -43.5521],
      ],
    ],
    [
      'Niterói',
      [
        [-22.8832, -43.1034],
        [-22.8905, -43.1103],
      ],
    ],
    [
      'São Gonçalo',
      [
        [-22.8268, -43.0539],
        [-22.8232, -43.0498],
      ],
    ],
  ])('%s: has statistics and is read live', async (_name, stops) => {
    const answer = await route(stops);
    expect(answer.coverage).toBe('full');
    expect(answer.sources).toMatchObject({
      liveAreas: ['RJ'],
      historyOnlyStops: false,
      watchesRoute: true,
    });
  });

  it.each<[string, [number, number][]]>([
    [
      'Petrópolis',
      [
        [-22.505, -43.1786],
        [-22.512, -43.182],
      ],
    ],
    [
      'Campos dos Goytacazes',
      [
        [-21.7545, -41.3244],
        [-21.7622, -41.3181],
      ],
    ],
    [
      'Volta Redonda',
      [
        [-22.5231, -44.1042],
        [-22.51, -44.09],
      ],
    ],
  ])('%s: has statistics only and says so', async (_name, stops) => {
    const answer = await route(stops);
    expect(answer.coverage).toBe('full');
    expect(answer.label).toBe('lowest_estimated');
    expect(answer.sources).toMatchObject({ historyOnlyStops: true, watchesRoute: false });
  });

  it('knows nothing about São Paulo', async () => {
    const answer = await route([
      [-23.5505, -46.6333],
      [-23.5614, -46.6559],
    ]);
    expect(answer).toMatchObject({ coverage: 'none', label: 'no_data' });
    expect(answer.sources.historyOnlyStops).toBe(false);
  });
});

describe('zone layer of the whole state', () => {
  interface Zones {
    zones: { source: string; kind: string }[];
  }

  it('answers every district, without favelas, in a light payload', async () => {
    const res = await zonesOf('-45.5,-24,-40,-20');
    expect(res.status, res.text).toBe(200);
    const { zones } = res.json as unknown as Zones;
    expect(zones.filter((z) => z.kind === 'cisp')).toHaveLength(137);
    expect(zones.some((z) => z.kind === 'favela')).toBe(false);
    expect(res.text.length).toBeLessThan(400_000);
  });

  it('keeps favelas on a city view and refuses an oversized box', async () => {
    const near = (await zonesOf('-43.3,-23,-43.14,-22.85')).json as unknown as Zones;
    expect(near.zones.some((z) => z.kind === 'favela')).toBe(true);
    expect((await zonesOf('-60,-30,-40,-20')).status).toBe(400);
  });
});

describe('bundled cut upgrade', () => {
  it('loads the new cut into a database that holds an older one', async () => {
    const db = getDb(t.env.DB);
    await db.delete(riskZones).where(eq(riskZones.externalRef, '134'));
    await db
      .update(riskSyncState)
      .set({ meta: '{}' })
      .where(eq(riskSyncState.provider, BASELINE_ID));
    await ensureBaseline(db, t.env, Date.now());
    const rows = await db.select().from(riskZones).where(eq(riskZones.provider, 'isp')).all();
    expect(rows).toHaveLength(baseline.districts.length);
  });
});
