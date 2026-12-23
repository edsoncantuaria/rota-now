/* Address search and reverse geocoding for the dispatcher: session required, rate limited,
 * provider chosen by env (see src/services/geocode.ts). */

import { Hono, type Context } from 'hono';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { allow } from '../lib/rate-limit';
import { MINUTE } from '../lib/time';
import {
  geocodeConfig,
  knownProvider,
  reverseAddress,
  searchAddress,
  suggestAddress,
  type GeoResult,
  type GeocodeConfig,
} from '../services/geocode';
import { lookupCep } from '../services/cep';
import { clientIp } from './http';

export const geocodeRoutes = new Hono<AppBindings>();

const LIMITS = { search: 30, suggest: 90, reverse: 30, cep: 60 } as const;

async function allowed(c: Context<AppBindings>, kind: keyof typeof LIMITS): Promise<boolean> {
  const key = `geocode:${kind}:${c.get('user').businessId}:${clientIp(c)}`;
  return allow(getDb(c.env), { key, max: LIMITS[kind], windowMs: MINUTE }, Date.now());
}

async function answer(
  c: Context<AppBindings>,
  kind: Exclude<keyof typeof LIMITS, 'cep'>,
  run: (config: GeocodeConfig) => Promise<GeoResult[] | null>,
): Promise<Response> {
  const config = geocodeConfig(c.env);
  if (!knownProvider(config.provider)) return c.json({ error: 'geocode_unconfigured' }, 503);
  if (!(await allowed(c, kind))) return c.json({ error: 'too_many_attempts' }, 429);
  const results = await run(config);
  if (results === null) return c.json({ error: 'geocode_failed' }, 502);
  return c.json({ results });
}

geocodeRoutes.get('/', async (c) => {
  const query = (c.req.query('q') ?? '').trim();
  if (query.length < 4 || query.length > 120) return c.json({ error: 'invalid_data' }, 400);
  const suggest = c.req.query('suggest') === '1';
  return answer(c, suggest ? 'suggest' : 'search', (config) =>
    suggest ? suggestAddress(config, query) : searchAddress(config, query),
  );
});

geocodeRoutes.get('/reverse', async (c) => {
  const lat = Number(c.req.query('lat') || NaN);
  const lng = Number(c.req.query('lng') || NaN);
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return c.json({ error: 'invalid_data' }, 400);
  return answer(c, 'reverse', (config) => reverseAddress(config, lat, lng));
});

geocodeRoutes.get('/cep', async (c) => {
  const cep = (c.req.query('cep') ?? '').trim();
  if (!/^\d{5}-?\d{3}$/.test(cep)) return c.json({ error: 'invalid_data' }, 400);
  if (!(await allowed(c, 'cep'))) return c.json({ error: 'too_many_attempts' }, 429);
  const found = await lookupCep(geocodeConfig(c.env), cep);
  if (found.ok) return c.json(found.address);
  return c.json({ error: found.error }, found.error === 'cep_not_found' ? 404 : 502);
});
