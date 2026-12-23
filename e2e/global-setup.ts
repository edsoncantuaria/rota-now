/* Doubles for the whole run, so no test needs the internet. */
import { createServer } from 'node:http';
import {
  ADMIN_PORT,
  FOGO_PORT,
  GEOCODE_PORT,
  MP_PORT,
  OPENROUTER_PORT,
  OSRM_PORT,
  SMTP_PORT,
  TILE_PORT,
} from '../playwright.config';
import { createOsrmDouble } from '../test/helpers/osrm-double';
import { createFogoDouble, createOpenRouterDouble } from '../test/helpers/risk-doubles';
import { createSmtpDouble } from '../test/helpers/smtp-double';
import { CEPS, PLACES } from './places';
import { startMercadoPagoDouble } from './mp-double';

const TILE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const smtp = createSmtpDouble('normal');
const osrm = createOsrmDouble();
const mp = startMercadoPagoDouble();
const fogo = createFogoDouble();
const openRouter = createOpenRouterDouble();
let tileCount = 0;

/** Address search in the Nominatim dialect: matches by name, “nada” answers empty. */
const geocode = createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://x');
  response.writeHead(200, { 'content-type': 'application/json' });
  const cep = /^\/ws\/(\d{8})\/json\/$/.exec(url.pathname)?.[1];
  if (cep) {
    response.end(JSON.stringify(CEPS[cep] ?? { erro: true }));
    return;
  }
  if (url.pathname === '/reverse') {
    const at = { lat: url.searchParams.get('lat'), lon: url.searchParams.get('lon') };
    response.end(JSON.stringify({ ...at, display_name: PLACES[2]!.name }));
    return;
  }
  const street = url.searchParams.get('street')?.replace(/^\d+\s+/, '');
  // The street is matched with or without a house number typed after it.
  const q = (street ?? url.searchParams.get('q') ?? '')
    .split(',')[0]!
    .replace(/\s+\d+\s*$/, '')
    .toLowerCase();
  const found = PLACES.filter(
    (p) => p.name.toLowerCase().includes(q) || (!!p.near && q.includes(p.near)),
  );
  response.end(
    JSON.stringify(
      found.map((p) => ({ lat: String(p.lat), lon: String(p.lng), display_name: p.name })),
    ),
  );
});

/** A minimal MapLibre style plus its raster tiles. */
const tiles = createServer((request, response) => {
  const cors = { 'access-control-allow-origin': '*' };
  const style = /\/style\/(light|dark)\.json/.exec(request.url ?? '');
  if (style) {
    response.writeHead(200, { ...cors, 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        version: 8,
        sources: {
          base: {
            type: 'raster',
            tileSize: 256,
            attribution: '© OpenStreetMap contributors',
            tiles: [`http://127.0.0.1:${TILE_PORT}/{z}/{x}/{y}.png`],
          },
        },
        layers: [
          {
            id: 'background',
            type: 'background',
            paint: { 'background-color': style[1] === 'dark' ? '#0d1218' : '#f1f1ec' },
          },
          { id: 'base', type: 'raster', source: 'base' },
        ],
      }),
    );
    return;
  }
  tileCount += 1;
  response.writeHead(200, { ...cors, 'content-type': 'image/png' });
  response.end(TILE_PNG);
});

/** Lets the specs read what the doubles received. */
const admin = createServer((request, response) => {
  const data = request.url === '/smtp-inbox' ? smtp.messages : { count: tileCount };
  response.writeHead(200, { 'content-type': 'application/json' });
  response.end(JSON.stringify(data));
});

export const servers: { close(done: () => void): unknown }[] = [
  smtp.server,
  osrm.server,
  geocode,
  tiles,
  admin,
  mp.server,
  fogo.server,
  openRouter.server,
];

const listen = (
  server: { listen(port: number, host: string, ready: () => void): unknown },
  port: number,
) => new Promise<void>((done) => void server.listen(port, '127.0.0.1', done));

export default async function globalSetup(): Promise<void> {
  await Promise.all([
    listen(smtp.server, SMTP_PORT),
    listen(osrm.server, OSRM_PORT),
    listen(geocode, GEOCODE_PORT),
    listen(tiles, TILE_PORT),
    listen(admin, ADMIN_PORT),
    listen(mp.server, MP_PORT),
    listen(fogo.server, FOGO_PORT),
    listen(openRouter.server, OPENROUTER_PORT),
  ]);
}
