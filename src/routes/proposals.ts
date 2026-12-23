import { Hono } from 'hono';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { announce, findProposal, listProposals, settle, sweep } from '../services/proposals';

export const proposalRoutes = new Hono<AppBindings>();

proposalRoutes.get('/', async (c) => {
  const { businessId } = c.get('user');
  const db = getDb(c.env);
  await sweep(db, c.env, businessId, Date.now());
  return c.json({
    now: Date.now(),
    proposals: await listProposals(db, businessId, {
      courierId: c.req.query('courierId'),
      orderId: c.req.query('orderId'),
    }),
  });
});

/** The central withdraws a proposal the driver has not answered. */
proposalRoutes.post('/:id/cancel', async (c) => {
  const user = c.get('user');
  const db = getDb(c.env);
  const now = Date.now();
  await sweep(db, c.env, user.businessId, now);
  const found = await findProposal(db, user.businessId, c.req.param('id'));
  if (!found) return c.json({ error: 'not_found' }, 404);
  const row = await settle(db, found.id, { status: 'canceled', by: user.name }, now);
  if (!row) return c.json({ error: 'proposal_closed' }, 409);
  await announce(c.env, row);
  return c.json({ ok: true });
});
