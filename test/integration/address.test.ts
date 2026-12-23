/* Structured addresses end to end: postal code lookup, the street check on geocoder answers,
 * and the fields kept from the dispatcher's form (or a spreadsheet) down to the driver's app. */
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { matchesStreet } from '../../src/domain/street-match';
import { assign, call, createTestApp, newCourier, signUp, type TestApp } from '../helpers/app';

const STREET = 'Rua Cleudes da Silva';
const feature = (name: string, number: string | undefined, lat: number) => ({
  geometry: { coordinates: [-43.405, lat] },
  properties: {
    ...(number ? { street: name, housenumber: number } : { name }),
    city: 'Rio de Janeiro',
    state: 'Rio de Janeiro',
  },
});

/** As seen live: the right street without the number, then other streets that have it. */
const PHOTON = [
  feature(STREET, undefined, -22.8816),
  feature('Rua Zacarias da Silva', '111', -22.9),
  feature('Rua Abel da Silva', '111', -22.91),
];

const state = { cepDown: false, nothing: false };

function createDouble(): Server {
  return createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://x');
    const json = (data: unknown) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(data));
    };
    const cep = /^\/ws\/(\d{8})\/json\/$/.exec(url.pathname)?.[1];
    if (cep) {
      if (state.cepDown) return void response.writeHead(503).end();
      if (cep !== '21745680') return json({ erro: true });
      return json({
        logradouro: STREET,
        bairro: 'Jardim Sulacap',
        localidade: 'Rio de Janeiro',
        uf: 'RJ',
      });
    }
    if (url.pathname === '/search') return json([]);
    return json({ features: state.nothing ? [] : PHOTON });
  });
}

const FIELDS = {
  cep: '21745680',
  street: STREET,
  houseNumber: 'S/N',
  complement: 'Casa 2',
  district: 'Jardim Sulacap',
  city: 'Rio de Janeiro',
  uf: 'RJ',
  reference: 'Portão azul',
};
const COMPOSED = `${STREET}, S/N, Casa 2, Jardim Sulacap, Rio de Janeiro - RJ, CEP 21745-680`;

let t: TestApp;
const double = createDouble();
beforeAll(async () => {
  const port = await new Promise<number>((done) =>
    double.listen(0, '127.0.0.1', () => done((double.address() as { port: number }).port)),
  );
  const base = `http://127.0.0.1:${port}`;
  t = await createTestApp({ GEOCODE_URL: base, GEOCODE_FALLBACK_URL: base, VIACEP_URL: base });
});
afterAll(async () => {
  double.close();
  await t.dispose();
});

describe('street check', () => {
  const row = (street: string) => ({ label: street, street, city: 'Rio de Janeiro' });

  it('ignores the street type, accents and common abbreviations', () => {
    expect(
      matchesStreet(
        'Av. Nossa Sra de Copacabana',
        true,
        row('Avenida Nossa Senhora de Copacabana'),
      ),
    ).toBe(true);
    expect(matchesStreet('Cleudes da Silva', true, row(STREET))).toBe(true);
    expect(matchesStreet(STREET, true, row('Rua Abel da Silva'))).toBe(false);
    expect(matchesStreet('Rua Cleudes da Sil', false, row(STREET), true)).toBe(true);
  });

  it('does not filter out a place, district or city by its context', () => {
    const market = { label: 'Mercado Central, Copacabana, Rio', name: 'Mercado Central' };
    expect(matchesStreet('Mercado Central Copacabana', false, market)).toBe(true);
    expect(matchesStreet('Rio de Janeiro', false, { label: 'Rio de Janeiro, Brasil' })).toBe(true);
  });
});

describe('suggestions and search never push another street', () => {
  it.each(['&suggest=1', ''])('keeps only the typed street (%s)', async (mode) => {
    const { cookie } = await signUp(t);
    const q = encodeURIComponent(`${STREET} 111, Rio de Janeiro`);
    const res = await call(t, 'GET', `/api/geocode?q=${q}${mode}`, { cookie });
    const { results } = res.json as unknown as { results: Record<string, unknown>[] };
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      approximate: true,
      label: `${STREET}, 111, Rio de Janeiro`,
      lat: -22.8816,
      uf: 'RJ',
    });
  });

  it('answers nothing rather than a wrong street', async () => {
    const { cookie } = await signUp(t);
    const q = encodeURIComponent('Rua Inexistente Qualquer 111, Rio de Janeiro');
    const res = await call(t, 'GET', `/api/geocode?q=${q}`, { cookie });
    expect(res.json).toEqual({ results: [] });
  });
});

describe('postal code', () => {
  it('returns street, district, city and state', async () => {
    const { cookie } = await signUp(t);
    const res = await call(t, 'GET', '/api/geocode/cep?cep=21745-680', { cookie });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({
      cep: '21745680',
      street: STREET,
      district: 'Jardim Sulacap',
      city: 'Rio de Janeiro',
      uf: 'RJ',
    });
  });

  it('tells apart a malformed code, an unknown one and a provider down', async () => {
    const account = await signUp(t);
    const get = (cep: string) =>
      call(t, 'GET', `/api/geocode/cep?cep=${cep}`, { cookie: account.cookie });
    expect((await get('123')).status).toBe(400);
    const unknown = await get('99999999');
    expect([unknown.status, unknown.json]).toEqual([404, { error: 'cep_not_found' }]);
    state.cepDown = true;
    const down = await get('01310100');
    expect([down.status, down.json]).toEqual([502, { error: 'cep_unavailable' }]);
    state.cepDown = false;
    expect((await call(t, 'GET', '/api/geocode/cep?cep=21745680')).status).toBe(401);
  });

  it('serves the courier app and never reaches the public service from a custom setup', async () => {
    const { token } = await newCourier(t, await signUp(t));
    const res = await call(t, 'GET', '/api/courier/cep?cep=21745680', { token });
    expect(res.json).toMatchObject({ street: STREET });
    const bare = await createTestApp({ GEOCODE_URL: 'http://127.0.0.1:1' });
    try {
      const account = await signUp(bare);
      const none = await call(bare, 'GET', '/api/geocode/cep?cep=21745680', {
        cookie: account.cookie,
      });
      expect(none.status).toBe(502);
    } finally {
      await bare.dispose();
    }
  });
});

describe('fields kept down to the driver', () => {
  it('composes the address of a load and keeps every piece, reference out of tracking', async () => {
    const account = await signUp(t);
    const courier = await newCourier(t, account);
    const created = await call(t, 'POST', '/api/orders', {
      cookie: account.cookie,
      body: {
        customer: 'Ana Prado',
        customerPhone: '(21) 98888-7777',
        region: 'centro',
        ...FIELDS,
        destLat: -22.8816,
        destLng: -43.405,
        pickup: { ...FIELDS, houseNumber: '45', name: 'Fornecedor', lat: -22.9, lng: -43.2 },
      },
    });
    expect(created.status).toBe(201);
    const { order } = created.json as unknown as {
      order: { id: string; publicToken: string };
    };
    const detail = await call(t, 'GET', `/api/orders/${order.id}`, { cookie: account.cookie });
    expect(detail.json).toMatchObject({
      order: { ...FIELDS, address: COMPOSED, store: { houseNumber: '45' } },
    });
    await assign(t, account, order.id, courier.id);
    const home = await call(t, 'GET', '/api/courier/me', { token: courier.token });
    expect(home.text).toContain('Portão azul');
    expect(home.json).toMatchObject({
      orders: [{ houseNumber: 'S/N', complement: 'Casa 2', address: COMPOSED }],
    });
    const tracked = await call(t, 'GET', `/api/track/${order.publicToken}`);
    expect(tracked.text).toContain('Casa 2');
    expect(tracked.text).not.toContain('Portão azul');
  });

  it('saves a plan with more stops than one statement can bind', async () => {
    const account = await signUp(t);
    const saved = await call(t, 'POST', '/api/routes/plans', {
      cookie: account.cookie,
      body: {
        start: { lat: -22.9, lng: -43.2 },
        singles: Array.from({ length: 12 }, (_, i) => ({
          ...FIELDS,
          lat: -22.9 - i / 1000,
          lng: -43.2,
        })),
      },
    });
    expect(saved.status).toBe(201);
  });

  it('keeps them on a registered place and on planned stops', async () => {
    const account = await signUp(t);
    const courier = await newCourier(t, account);
    await call(t, 'POST', '/api/stores', {
      cookie: account.cookie,
      body: { name: 'Depósito', ...FIELDS, lat: -22.8816, lng: -43.405 },
    });
    const places = await call(t, 'GET', '/api/stores', { cookie: account.cookie });
    expect(places.text).toContain(COMPOSED);
    const saved = await call(t, 'POST', '/api/routes/plans', {
      cookie: account.cookie,
      body: {
        start: { lat: -22.9, lng: -43.2 },
        singles: [{ ...FIELDS, lat: -22.8816, lng: -43.405 }],
      },
    });
    expect(saved.status).toBe(201);
    const { id } = saved.json as unknown as { id: string };
    const plan = await call(t, 'GET', `/api/routes/plans/${id}`, { cookie: account.cookie });
    expect(plan.text).toContain('"reference":"Portão azul"');
    await call(t, 'POST', `/api/routes/plans/${id}/assign`, {
      cookie: account.cookie,
      body: { courierId: courier.id },
    });
    const route = await call(t, 'GET', '/api/courier/route', { token: courier.token });
    expect(route.text).toContain('"complement":"Casa 2"');
    expect(route.text).toContain('"houseNumber":"S/N"');
  });
});

describe('spreadsheet import', () => {
  const run = async (csv: string) => {
    const account = await signUp(t);
    const res = await call(t, 'POST', '/api/orders/import', {
      cookie: account.cookie,
      body: { format: 'csv', data: csv },
    });
    const queue = await call(t, 'GET', '/api/orders', { cookie: account.cookie });
    return {
      report: res.json as unknown as { imported: number; errors: { error: string }[] },
      orders: (queue.json as unknown as { orders: Record<string, unknown>[] }).orders,
      account,
    };
  };

  it('fills the street from the postal code and keeps number and notes', async () => {
    const { account } = await signUp(t).then((a) => ({ account: a }));
    const res = await call(t, 'POST', '/api/orders/import', {
      cookie: account.cookie,
      body: {
        format: 'csv',
        data: `cliente,telefone,cep,numero,complemento,referencia,loja\nAna Prado,21988887777,21745-680,111,Casa 2,Portão azul,CD Centro`,
      },
    });
    expect(res.json).toMatchObject({ imported: 1, errors: [] });
    const queue = await call(t, 'GET', '/api/orders', { cookie: account.cookie });
    expect(queue.json).toMatchObject({
      orders: [
        {
          cep: '21745680',
          street: STREET,
          houseNumber: '111',
          complement: 'Casa 2',
          reference: 'Portão azul',
          city: 'Rio de Janeiro',
          dest: { lat: -22.8816 },
        },
      ],
    });
  });

  it('lets a neighbourhood name the region and fill the district', async () => {
    const { report, orders } = await run(
      'cliente,telefone,endereco,bairro,loja\nAna Prado,21988887777,"Rua do Mercado, 10",Centro,CD Centro',
    );
    expect(report).toMatchObject({ imported: 1, errors: [] });
    expect(orders[0]).toMatchObject({ region: 'centro', district: 'Centro' });
  });

  it('does not invent a point for a street the map does not have', async () => {
    const { report, orders } = await run(
      'cliente,telefone,endereco,numero,cidade,loja\nAna Prado,21988887777,Rua Inexistente Qualquer,9,Rio de Janeiro,CD Centro',
    );
    expect(report.errors).toContainEqual(expect.objectContaining({ error: 'place_not_found' }));
    expect(orders).toHaveLength(0);
  });
});
