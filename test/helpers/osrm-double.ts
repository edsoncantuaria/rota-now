/* Local OSRM double for route/table tests (tests only). No external network is used. */
import { createServer, type Server } from 'node:http';

const EARTH_RADIUS_M = 6_371_000;
const rad = (deg: number): number => (deg * Math.PI) / 180;
const haversineM = (a: { lat: number; lng: number }, b: { lat: number; lng: number }): number => {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
};

const ROAD_FACTOR = 1.25;
const SPEED_MPS = 8;
const STREET_NAMES = ['Rua do Ouvidor', 'Av. Rio Branco', 'Rua da Carioca', 'Av. Atlântica'];

function parseCoords(path: string): { lat: number; lng: number }[] | null {
  const match = /\/v1\/driving\/([^/?]+)/.exec(path);
  if (!match?.[1]) return null;
  const points: { lat: number; lng: number }[] = [];
  for (const pair of match[1].split(';')) {
    const [lngRaw, latRaw] = pair.split(',').map(Number);
    if (lngRaw === undefined || latRaw === undefined) return null;
    if (!Number.isFinite(latRaw) || !Number.isFinite(lngRaw)) return null;
    points.push({ lat: latRaw, lng: lngRaw });
  }
  return points;
}

export function createOsrmDouble() {
  const requests: { path: string }[] = [];
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://osrm.local');
    requests.push({ path: url.pathname + url.search });
    const json = (data: unknown) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(data));
    };
    const points = parseCoords(url.pathname);
    if (!points || points.length < 2) {
      response.writeHead(400).end();
      return;
    }
    if (url.pathname.startsWith('/route/v1/driving/')) {
      let distance = 0;
      let duration = 0;
      const coordinates: [number, number][] = [];
      const steps: Record<string, unknown>[] = [];
      for (let i = 1; i < points.length; i += 1) {
        const from = points[i - 1] as { lat: number; lng: number };
        const to = points[i] as { lat: number; lng: number };
        const legDistance = haversineM(from, to) * ROAD_FACTOR;
        const legDuration = legDistance / SPEED_MPS;
        distance += legDistance;
        duration += legDuration;
        if (i === 1) coordinates.push([from.lng, from.lat]);
        coordinates.push([(from.lng + to.lng) / 2, (from.lat + to.lat) / 2]);
        coordinates.push([to.lng, to.lat]);
        steps.push({
          name: STREET_NAMES[(i - 1) % STREET_NAMES.length],
          maneuver: { type: i === 1 ? 'depart' : 'turn', modifier: i === 1 ? 'straight' : 'right' },
          distance: Math.round(legDistance),
          duration: Math.round(legDuration),
        });
      }
      const routes = [
        { distance, duration, geometry: { type: 'LineString', coordinates }, legs: [{ steps }] },
      ];
      // A second, longer path that bows north, as OSRM alternatives would for a single leg.
      if (url.searchParams.has('alternatives') && points.length === 2) {
        const [from, to] = points as [{ lat: number; lng: number }, { lat: number; lng: number }];
        routes.push({
          distance: distance * 1.3,
          duration: duration * 1.3,
          geometry: {
            type: 'LineString',
            coordinates: [
              [from.lng, from.lat],
              [(from.lng + to.lng) / 2, (from.lat + to.lat) / 2 + 0.008],
              [to.lng, to.lat],
            ],
          },
          legs: [{ steps }],
        });
      }
      json({ code: 'Ok', routes });
      return;
    }
    if (url.pathname.startsWith('/table/v1/driving/')) {
      const n = points.length;
      const durations: number[][] = [];
      const distances: number[][] = [];
      for (let i = 0; i < n; i += 1) {
        durations.push([]);
        distances.push([]);
        for (let j = 0; j < n; j += 1) {
          const meters = i === j ? 0 : haversineM(points[i]!, points[j]!) * ROAD_FACTOR;
          (distances[i] as number[]).push(meters);
          (durations[i] as number[]).push(meters / SPEED_MPS);
        }
      }
      json({ code: 'Ok', durations, distances });
      return;
    }
    response.writeHead(404).end();
  });
  const listen = (): Promise<number> =>
    new Promise((done) => {
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        done(typeof address === 'object' && address ? address.port : 0);
      });
    });
  const close = (): Promise<void> => new Promise((done) => server.close(() => done()));
  return { server, requests, listen, close };
}
