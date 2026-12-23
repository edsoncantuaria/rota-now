import { Hono } from 'hono';
import { z } from 'zod';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { allow } from '../lib/rate-limit';
import { buzzFor } from '../risk/buzz/service';

export const BUZZ_LIMIT = { max: 10, windowMs: 60_000 };

const query = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  label: z.string().max(200).default(''),
});

/** Mounted under /api/risk/buzz, behind the dispatcher session. */
export const buzzRoutes = new Hono<AppBindings>().get('/', async (c) => {
  const parsed = query.safeParse(c.req.query());
  if (!parsed.success || !c.req.query('lat') || !c.req.query('lng'))
    return c.json({ error: 'invalid_data' }, 400);
  const db = getDb(c.env);
  const now = Date.now();
  if (!(await allow(db, { key: `buzz:${c.get('user').userId}`, ...BUZZ_LIMIT }, now)))
    return c.json({ error: 'too_many_attempts' }, 429);
  return c.json(await buzzFor(db, c.env, parsed.data, now));
});
