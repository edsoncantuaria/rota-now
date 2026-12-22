import { Hono } from 'hono';
import { getDb } from '../db/client';
import { brandingInput } from '../domain/branding';
import type { AppBindings } from '../env';
import { labelBranding, removeBranding, saveBranding } from '../services/branding';
import { readBody } from './http';

/** Reading is open to the whole team; changes are refused to viewers by `requireWrite`. */
export const brandingRoutes = new Hono<AppBindings>();

brandingRoutes.get('/', async (c) =>
  c.json({ branding: await labelBranding(getDb(c.env.DB), c.get('user').businessId) }, 200, {
    'cache-control': 'no-store',
  }),
);

brandingRoutes.put('/', async (c) => {
  const body = await readBody(c, brandingInput);
  if ('response' in body) return body.response;
  const branding = await saveBranding(
    getDb(c.env.DB),
    c.get('user').businessId,
    body.data,
    Date.now(),
  );
  return c.json({ branding });
});

brandingRoutes.delete('/', async (c) =>
  c.json({ branding: await removeBranding(getDb(c.env.DB), c.get('user').businessId) }),
);
