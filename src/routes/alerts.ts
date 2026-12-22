import { Hono } from 'hono';
import { alertReassignInput } from '../domain/validation';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { acknowledgeAlert, listAlerts, reassignAlert, scanAlerts } from '../services/alerts';
import { readBody } from './http';

export const alertRoutes = new Hono<AppBindings>();

alertRoutes.get('/', async (c) => {
  const { businessId } = c.get('user');
  const status = c.req.query('status');
  const type = c.req.query('type');
  const alerts = await listAlerts(getDb(c.env.DB), businessId, {
    ...(status ? { status } : {}),
    ...(type ? { type } : {}),
  });
  return c.json({ alerts });
});

alertRoutes.post('/scan', async (c) => {
  const { businessId } = c.get('user');
  const result = await scanAlerts(getDb(c.env.DB), c.env, businessId, Date.now());
  return c.json(result);
});

alertRoutes.post('/:id/acknowledge', async (c) => {
  const user = c.get('user');
  const alert = await acknowledgeAlert(
    getDb(c.env.DB),
    c.env,
    user.businessId,
    c.req.param('id'),
    user.userId,
    Date.now(),
  );
  if (!alert) return c.json({ error: 'not_found' }, 404);
  return c.json({ ok: true, alert });
});

const REASSIGN_STATUS = {
  not_found: 404,
  no_order: 409,
  invalid_state: 409,
  conflict: 409,
  courier_unavailable: 409,
  courier_busy: 409,
} as const;

alertRoutes.post('/:id/reassign', async (c) => {
  const { businessId } = c.get('user');
  const body = await readBody(c, alertReassignInput);
  if ('response' in body) return body.response;
  const result = await reassignAlert(
    getDb(c.env.DB),
    c.env,
    businessId,
    c.req.param('id'),
    body.data.courierId,
    Date.now(),
  );
  if (!result.ok) return c.json({ error: result.error }, REASSIGN_STATUS[result.error]);
  return c.json({ ok: true, alert: result.alert, orderId: result.orderId });
});
