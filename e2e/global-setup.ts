/* Global doubles for the whole e2e run (tests only): SMTP, geocoding, raster tiles and the
 * Mercado Pago API, plus a tiny admin HTTP server the specs use to read/set their state. */
import { createServer, type Server } from 'node:http';
import { SMTP_PORT, GEOCODE_PORT, TILE_PORT, MP_PORT } from '../playwright.config';
import { startMercadoPagoDouble } from './mp-double';
import { createSmtpDouble } from '../test/helpers/smtp-double';

const ADMIN_PORT = 18897;

const TILE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** SMTP reset mail. */
export const smtp = createSmtpDouble('normal');
/** Address search in the Nominatim dialect; queries with “nada” answer empty. */
export const geocode: Server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://x');
  const q = url.searchParams.get('q') ?? '';
  const results = q.includes('nada')
    ? []
    : [
        { lat: '-22.9068', lon: '-43.1729', display_name: 'Praça XV de Novembro, Centro' },
        { lat: '-22.9111', lon: '-43.1802', display_name: 'Av. Rio Branco, 1, Centro' },
      ];
  response.writeHead(200, { 'content-type': 'application/json' });
  response.end(JSON.stringify(results));
});
/** Raster tiles: one PNG per tile; /__count via the admin server tells how many arrived. */
export const tiles: Server = createServer((request, response) => {
  tileCount += 1;
  response.writeHead(200, {
    'content-type': 'image/png',
    'access-control-allow-origin': '*',
  });
  response.end(TILE_PNG);
});
let tileCount = 0;

/** Mercado Pago API + hosted checkout. */
export const mp = startMercadoPagoDouble();

export const admin: Server = createServer((request, response) => {
  const json = (data: unknown) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(data));
  };
  const chunks: Buffer[] = [];
  request.on('data', (c: Buffer) => chunks.push(c));
  request.on('end', () => {
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
    if (request.url === '/smtp-inbox') return json(smtp.messages);
    if (request.url === '/tiles-count') return json({ count: tileCount });
    if (request.url === '/tiles-reset') {
      tileCount = 0;
      return json({ count: 0 });
    }
    if (request.url === '/mp-state') return json(mp.state);
    if (request.url === '/mp-state' && request.method === 'POST') return json(mp.state);
    if (request.url === '/mp-set') {
      Object.assign(mp.state, body as Record<string, unknown>);
      return json(mp.state);
    }
    response.writeHead(404).end();
  });
});

const listen = (server: Server, port: number) =>
  new Promise<void>((done) => server.listen(port, '127.0.0.1', done));

export default async function globalSetup(): Promise<void> {
  await Promise.all([
    listen(smtp.server, SMTP_PORT),
    listen(geocode, GEOCODE_PORT),
    listen(tiles, TILE_PORT),
    listen(mp.server, MP_PORT),
    listen(admin, ADMIN_PORT),
  ]);
}
