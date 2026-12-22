/* Address search for the new-order dialog: dispatcher session required, rate limited,
 * provider chosen by env (see src/services/geocode.ts). */

import { Hono } from 'hono';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { allow } from '../lib/rate-limit';
import { MINUTE } from '../lib/time';
import { geocodeConfig, knownProvider, searchAddress } from '../services/geocode';
import { clientIp } from './http';

export const geocodeRoutes = new Hono<AppBindings>();

const SEARCH_LIMIT = { max: 30, windowMs: MINUTE };

geocodeRoutes.get('/', async (c) => {
  const config = geocodeConfig(c.env);
  if (!knownProvider(config.provider)) return c.json({ error: 'geocode_unconfigured' }, 503);
  const query = (c.req.query('q') ?? '').trim();
  if (query.length < 4 || query.length > 120) return c.json({ error: 'invalid_data' }, 400);
  const db = getDb(c.env.DB);
  const key = `geocode:${c.get('user').businessId}:${clientIp(c)}`;
  if (!(await allow(db, { key, ...SEARCH_LIMIT }, Date.now())))
    return c.json({ error: 'too_many_attempts' }, 429);
  const results = await searchAddress(config, query);
  if (results === null) return c.json({ error: 'geocode_failed' }, 502);
  return c.json({ results });
});
