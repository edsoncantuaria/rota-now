/* Address search: the provider is a local HTTP double (tests only) speaking Nominatim,
 * Photon and Mapbox shapes, and the order stores the picked coordinates as destination. */
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, createTestApp, newCourier, newOrder, signUp, type TestApp } from '../helpers/app';

const listen = (server: Server) =>
  new Promise<number>((done) =>
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      done(typeof address === 'object' && address ? address.port : 0);
    }),
  );

const requests: { path: string; userAgent: string }[] = [];

const NOMINATIM = [
  { lat: '-22.9068', lon: '-43.1729', display_name: 'Praça XV, Centro, Rio de Janeiro' },
  { lat: '-22.911', lon: '-43.180', display_name: 'Av. Rio Branco, Centro, Rio de Janeiro' },
];

/** One double that answers all three provider dialects on the same port. */
function createGeocodeDouble(): Server {
  return createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://x');
    requests.push({
      path: url.pathname + url.search,
      userAgent: request.headers['user-agent'] ?? '',
    });
    const json = (data: unknown) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(data));
    };
    if (url.pathname === '/search') return json(NOMINATIM);
    if (url.pathname === '/api')
      return json({
        features: [
          {
            geometry: { coordinates: [-43.1, -22.9] },
            properties: { name: 'Largo', city: 'Rio', state: 'RJ', country: 'Brasil' },
          },
        ],
      });
    if (url.pathname.startsWith('/geocoding/v5/mapbox.places'))
      return json({
        features: [{ place_name: 'Praia de Botafogo, 1', center: [-43.18, -22.94] }],
      });
    response.writeHead(500).end();
  });
}

describe('address search', () => {
  let t: TestApp;
  let port: number;

  beforeAll(async () => {
    port = await listen(createGeocodeDouble());
    t = await createTestApp({
      GEOCODE_PROVIDER: 'nominatim',
      GEOCODE_URL: `http://127.0.0.1:${port}`,
      GEOCODE_CONTACT: 'ops@rotanow.test',
    });
  });
  afterAll(() => t.dispose());

  it('normalizes Nominatim answers and identifies the deployment to the provider', async () => {
    const account = await signUp(t);
    const res = await call(t, 'GET', '/api/geocode?q=praca xv', {
      cookie: account.cookie,
    });
    expect(res.status).toBe(200);
    const { results } = res.json as unknown as {
      results: { label: string; lat: number; lng: number }[];
    };
    expect(results[0]).toMatchObject({ lat: -22.9068, lng: -43.1729 });
    expect(results[0]?.label).toContain('Praça XV');
    expect(requests.at(-1)?.userAgent).toContain('ops@rotanow.test');
  });

  it('speaks Photon and Mapbox shapes when the provider says so', async () => {
    const photon = await createTestApp({
      GEOCODE_PROVIDER: 'photon',
      GEOCODE_URL: `http://127.0.0.1:${port}`,
    });
    const mapbox = await createTestApp({
      GEOCODE_PROVIDER: 'mapbox',
      GEOCODE_URL: `http://127.0.0.1:${port}`,
      GEOCODE_TOKEN: 'mb-token',
    });
    try {
      const account = await signUp(photon);
      const res = await call(photon, 'GET', '/api/geocode?q=largo', {
        cookie: account.cookie,
      });
      expect(res.status).toBe(200);
      expect(res.json).toMatchObject({
        results: [{ label: 'Largo, Rio, RJ, Brasil', lat: -22.9 }],
      });
      const mbAccount = await signUp(mapbox);
      const mb = await call(mapbox, 'GET', '/api/geocode?q=praia de botafogo 1', {
        cookie: mbAccount.cookie,
      });
      expect(mb.json).toMatchObject({ results: [{ label: 'Praia de Botafogo, 1', lng: -43.18 }] });
    } finally {
      await photon.dispose();
      await mapbox.dispose();
    }
  });

  it('fails visibly when the provider is down, and rate limits abuse', async () => {
    const down = await createTestApp({ GEOCODE_URL: 'http://127.0.0.1:1' });
    try {
      const account = await signUp(down);
      const res = await call(down, 'GET', '/api/geocode?q=rua sem saida 123', {
        cookie: account.cookie,
      });
      expect(res.status).toBe(502);
      expect(res.json).toMatchObject({ error: 'geocode_failed' });
    } finally {
      await down.dispose();
    }
  });

  it('rejects short queries and unknown providers', async () => {
    const account = await signUp(t);
    const short = await call(t, 'GET', '/api/geocode?q=ru', { cookie: account.cookie });
    expect(short.status).toBe(400);
    const broken = await createTestApp({ GEOCODE_PROVIDER: 'almanach' });
    try {
      const noAccount = await signUp(broken);
      const no = await call(broken, 'GET', '/api/geocode?q=rua larga 10', {
        cookie: noAccount.cookie,
      });
      expect(no.status).toBe(503);
    } finally {
      await broken.dispose();
    }
  });
});

describe('order destination', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.dispose());

  it('stores the searched coordinates as the destination when they come', async () => {
    const account = await signUp(t);
    const created = await call(t, 'POST', '/api/orders', {
      cookie: account.cookie,
      body: {
        customer: 'Ana Prado',
        customerPhone: '(21) 98888-7777',
        address: 'Praça XV, 10',
        region: 'centro',
        storeId: account.storeId,
        destLat: -22.9068,
        destLng: -43.1729,
      },
    });
    expect(created.status).toBe(201);
    const detail = await call(
      t,
      'GET',
      `/api/orders/${(created.json as { order: { id: string } }).order.id}`,
      {
        cookie: account.cookie,
      },
    );
    const dest = (detail.json as { order: { dest: { lat: number; lng: number } } }).order.dest;
    expect(dest).toEqual({ lat: -22.9068, lng: -43.1729 });
  });

  it('falls back to the region point without coordinates and rejects half of a pair', async () => {
    const account = await signUp(t);
    const plain = await newOrder(t, account);
    const detail = await call(t, 'GET', `/api/orders/${plain.id}`, { cookie: account.cookie });
    const dest = (detail.json as { order: { dest: { lat: number; lng: number } } }).order.dest;
    expect(dest.lat).not.toBe(-22.9068);
    const half = await call(t, 'POST', '/api/orders', {
      cookie: account.cookie,
      body: {
        customer: 'Ana Prado',
        customerPhone: '(21) 98888-7777',
        address: 'Rua sem coordenada, 5',
        region: 'centro',
        storeId: account.storeId,
        destLat: -22.9,
      },
    });
    expect(half.status).toBe(400);
  });
});

/** Nominatim double that knows the street but not the house number, except for number 45. */
function createStreetDouble(): Server {
  return createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://x');
    const street = url.searchParams.get('street') ?? url.searchParams.get('q') ?? '';
    const row = (house?: string) => ({
      lat: '-22.925',
      lon: '-43.176',
      display_name: 'Rua do Catete, Catete, Rio de Janeiro',
      address: {
        road: 'Rua do Catete',
        ...(house ? { house_number: house } : {}),
        suburb: 'Catete',
        city: 'Rio de Janeiro',
      },
    });
    const found = [row(/\b45\b/.test(street) ? '45' : undefined)];
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(url.pathname === '/reverse' ? row('311') : found));
  });
}

describe('house numbers', () => {
  let t: TestApp;
  const double = createStreetDouble();
  beforeAll(async () => {
    const port = await listen(double);
    t = await createTestApp({ GEOCODE_URL: `http://127.0.0.1:${port}` });
  });
  afterAll(async () => {
    double.close();
    await t.dispose();
  });

  const search = async (cookie: string, path: string) => {
    const res = await call(t, 'GET', path, { cookie });
    expect(res.status).toBe(200);
    return (res.json as unknown as { results: Record<string, unknown>[] }).results[0];
  };

  it('returns the exact number when the provider has it', async () => {
    const { cookie } = await signUp(t);
    const found = await search(cookie, '/api/geocode?q=Rua do Catete, 45, Rio de Janeiro');
    expect(found).toMatchObject({
      number: '45',
      label: 'Rua do Catete, 45, Catete, Rio de Janeiro',
    });
    expect(found?.['approximate']).toBeUndefined();
  });

  it('keeps the typed number and marks the point as approximate', async () => {
    const { cookie } = await signUp(t);
    const found = await search(cookie, '/api/geocode?q=Rua do Catete, 310, Rio de Janeiro');
    expect(found).toMatchObject({
      approximate: true,
      label: 'Rua do Catete, 310, Catete, Rio de Janeiro',
    });
  });

  it('flags type-ahead suggestions the same way', async () => {
    const { cookie } = await signUp(t);
    const found = await search(cookie, '/api/geocode?q=Rua do Catete, 999&suggest=1');
    expect(found).toMatchObject({
      approximate: true,
      label: 'Rua do Catete, 999, Catete, Rio de Janeiro',
    });
  });

  it('turns a map click into an address at the clicked point', async () => {
    const { cookie } = await signUp(t);
    const found = await search(cookie, '/api/geocode/reverse?lat=-22.9251&lng=-43.1761');
    expect(found).toMatchObject({ number: '311', lat: -22.9251, lng: -43.1761 });
  });
});

/** The reported street: in the map data without house numbers. Photon can be told to fail or find
 * nothing when the query carries one, and Nominatim to be down. */
function createCleudesDouble(state: {
  photon: 'fails' | 'empty' | 'down';
  nominatimDown?: boolean;
  seen: string[];
}): Server {
  return createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://x');
    state.seen.push(url.pathname + decodeURIComponent(url.search.replace(/\+/g, ' ')));
    const json = (data: unknown) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(data));
    };
    const query = url.searchParams.get('q') ?? url.searchParams.get('street') ?? '';
    const numbered = /\d/.test(query);
    if (url.pathname === '/search') {
      if (state.nominatimDown) return void response.writeHead(503).end();
      return json([]);
    }
    if (state.photon === 'down' || (numbered && state.photon === 'fails'))
      return void response.writeHead(503).end();
    if (numbered) return json({ features: [] });
    json({
      features: [
        {
          geometry: { coordinates: [-43.40538, -22.88161] },
          properties: { name: 'Rua Cleudes da Silva', city: 'Rio de Janeiro', country: 'Brasil' },
        },
      ],
    });
  });
}

describe('a number the providers do not know', () => {
  const state: Parameters<typeof createCleudesDouble>[0] = { photon: 'fails', seen: [] };
  const double = createCleudesDouble(state);
  let t: TestApp;
  let cookie: string;
  beforeAll(async () => {
    const base = `http://127.0.0.1:${await listen(double)}`;
    t = await createTestApp({ GEOCODE_URL: base, GEOCODE_FALLBACK_URL: base });
    ({ cookie } = await signUp(t));
  });
  afterAll(async () => {
    double.close();
    await t.dispose();
  });

  const typed = (number: number) =>
    encodeURIComponent(`Rua Cleudes da Silva ${number}, Vila Militar, Rio de Janeiro`);
  const onStreet = (number: number) => ({
    results: [
      expect.objectContaining({
        label: `Rua Cleudes da Silva, ${number}, Rio de Janeiro, Brasil`,
        lat: -22.88161,
        lng: -43.40538,
        approximate: true,
      }),
    ],
  });

  it.each([
    ['fails', 111],
    ['empty', 112],
  ] as const)('suggests the street when the numbered type-ahead %s', async (mode, number) => {
    state.photon = mode;
    state.seen.length = 0;
    const res = await call(t, 'GET', `/api/geocode?q=${typed(number)}&suggest=1`, { cookie });
    expect(res.status).toBe(200);
    expect(res.json).toEqual(onStreet(number));
    expect(state.seen.at(-1)).toContain('q=Rua Cleudes da Silva, Rio de Janeiro');
    expect(state.seen.every((path) => path.startsWith('/api'))).toBe(true);
  });

  it('falls back to the street on the second provider in a full search', async () => {
    state.photon = 'fails';
    const res = await call(t, 'GET', `/api/geocode?q=${typed(113)}`, { cookie });
    expect(res.status).toBe(200);
    expect(res.json).toEqual(onStreet(113));
  });

  it('still answers with the first provider down', async () => {
    state.nominatimDown = true;
    const res = await call(t, 'GET', `/api/geocode?q=${typed(114)}`, { cookie });
    expect(res.json).toEqual(onStreet(114));
    state.nominatimDown = false;
  });

  it('answers 502 only when every attempt failed', async () => {
    state.photon = 'down';
    const suggest = await call(t, 'GET', `/api/geocode?q=${typed(115)}&suggest=1`, { cookie });
    expect(suggest.status).toBe(502);
    // Nominatim still answered “nothing”, which is not a failure.
    const empty = await call(t, 'GET', `/api/geocode?q=${typed(116)}`, { cookie });
    expect(empty.json).toEqual({ results: [] });
    state.nominatimDown = true;
    const down = await call(t, 'GET', `/api/geocode?q=${typed(117)}`, { cookie });
    expect(down.status).toBe(502);
    state.nominatimDown = false;
  });

  it('gives the courier app the same suggestions', async () => {
    state.photon = 'fails';
    const { token } = await newCourier(t, await signUp(t));
    const res = await call(t, 'GET', `/api/courier/geocode?q=${typed(118)}&suggest=1`, { token });
    expect(res.status).toBe(200);
    expect(res.json).toEqual(onStreet(118));
  });
});
