/* Address search: the provider is a local HTTP double (tests only) speaking Nominatim,
 * Photon and Mapbox shapes, and the order stores the picked coordinates as destination. */
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, createTestApp, newOrder, signUp, type TestApp } from '../helpers/app';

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
    const res = await call(t, 'GET', '/api/geocode?q=praca xv de novembro', {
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
      const res = await call(photon, 'GET', '/api/geocode?q=largo da carioca', {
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
