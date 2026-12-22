/* Webhook endpoints of a business: only admins see or change them. */
import { Hono } from 'hono';
import { requireAdmin } from '../auth/middleware';
import { webhookInput } from '../domain/validation';
import { getDb } from '../db/client';
import { isDemo } from '../demo';
import type { AppBindings } from '../env';
import {
  createEndpoint,
  listEndpoints,
  pingEndpoint,
  removeEndpoint,
  webhookUrlAllowed,
} from '../services/webhooks-out';
import { readBody } from './http';

export const integrationRoutes = new Hono<AppBindings>();

integrationRoutes.use('*', requireAdmin);

// The public demo is shared: it must not be usable to send requests to other people's servers.
integrationRoutes.use('*', async (c, next) => {
  if (c.req.method !== 'GET' && isDemo(c.env)) return c.json({ error: 'demo_forbidden' }, 403);
  return next();
});

integrationRoutes.get('/webhooks', async (c) =>
  c.json({ endpoints: await listEndpoints(getDb(c.env), c.get('user').businessId) }),
);

integrationRoutes.post('/webhooks', async (c) => {
  const body = await readBody(c, webhookInput);
  if ('response' in body) return body.response;
  if (!webhookUrlAllowed(body.data.url, c.env.WEBHOOK_ALLOW_LOCAL === '1'))
    return c.json({ error: 'webhook_url' }, 400);
  const created = await createEndpoint(
    getDb(c.env),
    c.get('user').businessId,
    body.data,
    Date.now(),
  );
  if (created === 'limit') return c.json({ error: 'webhook_limit' }, 409);
  return c.json(created, 201);
});

integrationRoutes.post('/webhooks/:id/test', async (c) => {
  const delivered = await pingEndpoint(
    getDb(c.env),
    c.env,
    c.get('user').businessId,
    c.req.param('id'),
    Date.now(),
  );
  if (delivered === null) return c.json({ error: 'not_found' }, 404);
  return c.json({ delivered });
});

integrationRoutes.delete('/webhooks/:id', async (c) => {
  const removed = await removeEndpoint(getDb(c.env), c.get('user').businessId, c.req.param('id'));
  return removed ? c.json({ ok: true }) : c.json({ error: 'not_found' }, 404);
});
