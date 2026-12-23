import { Hono } from 'hono';
import { requireAdmin } from '../auth/middleware';
import {
  deliveryWindowInput,
  settingsInput,
  storeInput,
  storePatchInput,
  teamMemberInput,
  teamRoleInput,
} from '../domain/validation';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { unreadOverview, messageAudio } from '../services/chat';
import {
  addDeliveryWindow,
  businessSettings,
  createStore,
  createTeamMember,
  globalSearch,
  listStores,
  listTeam,
  removeDeliveryWindow,
  removeStore,
  removeTeamMember,
  updateSettings,
  updateStore,
  updateTeamRole,
} from '../services/org';
import { readBody } from './http';

export const storeRoutes = new Hono<AppBindings>();

storeRoutes.get('/', async (c) => {
  return c.json({ stores: await listStores(getDb(c.env), c.get('user').businessId) });
});

storeRoutes.post('/', async (c) => {
  const body = await readBody(c, storeInput);
  if ('response' in body) return body.response;
  const store = await createStore(getDb(c.env), c.get('user').businessId, body.data);
  return c.json({ store }, 201);
});

storeRoutes.patch('/:id', async (c) => {
  const body = await readBody(c, storePatchInput);
  if ('response' in body) return body.response;
  const updated = await updateStore(
    getDb(c.env),
    c.get('user').businessId,
    c.req.param('id'),
    body.data,
  );
  if (!updated) return c.json({ error: 'not_found' }, 404);
  return c.json({ ok: true });
});

storeRoutes.delete('/:id', async (c) => {
  const result = await removeStore(getDb(c.env), c.get('user').businessId, c.req.param('id'));
  if (result !== 'ok') return c.json({ error: result }, result === 'not_found' ? 404 : 409);
  return c.json({ ok: true });
});

storeRoutes.post('/:id/windows', async (c) => {
  const body = await readBody(c, deliveryWindowInput);
  if ('response' in body) return body.response;
  const saved = await addDeliveryWindow(
    getDb(c.env),
    c.get('user').businessId,
    c.req.param('id'),
    body.data,
    Date.now(),
  );
  if (!saved) return c.json({ error: 'not_found' }, 404);
  return c.json(saved, 201);
});

storeRoutes.delete('/:id/windows/:windowId', async (c) => {
  const removed = await removeDeliveryWindow(
    getDb(c.env),
    c.get('user').businessId,
    c.req.param('id'),
    c.req.param('windowId'),
  );
  if (!removed) return c.json({ error: 'not_found' }, 404);
  return c.json({ ok: true });
});

export const teamRoutes = new Hono<AppBindings>();

teamRoutes.get('/', async (c) => {
  const { businessId, userId } = c.get('user');
  const members = await listTeam(getDb(c.env), businessId);
  return c.json({ members: members.map((m) => ({ ...m, self: m.id === userId })) });
});

teamRoutes.post('/', requireAdmin, async (c) => {
  const body = await readBody(c, teamMemberInput);
  if ('response' in body) return body.response;
  const created = await createTeamMember(
    getDb(c.env),
    c.get('user').businessId,
    body.data,
    Date.now(),
  );
  if ('error' in created) return c.json({ error: created.error }, 409);
  return c.json({ member: created.member }, 201);
});

teamRoutes.patch('/:id', requireAdmin, async (c) => {
  const body = await readBody(c, teamRoleInput);
  if ('response' in body) return body.response;
  const result = await updateTeamRole(
    getDb(c.env),
    c.get('user').businessId,
    c.req.param('id'),
    body.data,
  );
  if (result === 'not_found') return c.json({ error: result }, 404);
  if (result === 'last_admin') return c.json({ error: result }, 409);
  return c.json({ ok: true });
});

teamRoutes.delete('/:id', requireAdmin, async (c) => {
  const result = await removeTeamMember(
    getDb(c.env),
    c.get('user').businessId,
    c.req.param('id'),
    c.get('user').userId,
  );
  if (result === 'not_found') return c.json({ error: result }, 404);
  if (result === 'last_admin' || result === 'self') return c.json({ error: result }, 409);
  return c.json({ ok: true });
});

export const settingsRoutes = new Hono<AppBindings>();

settingsRoutes.get('/', async (c) => {
  const settings = await businessSettings(getDb(c.env), c.get('user').businessId);
  if (!settings) return c.json({ error: 'not_found' }, 404);
  return c.json({ settings });
});

settingsRoutes.patch('/', requireAdmin, async (c) => {
  const body = await readBody(c, settingsInput);
  if ('response' in body) return body.response;
  const settings = await updateSettings(getDb(c.env), c.get('user').businessId, body.data);
  return c.json({ ok: true, settings });
});

export const searchRoutes = new Hono<AppBindings>();

searchRoutes.get('/', async (c) => {
  const q = c.req.query('q') ?? '';
  return c.json(await globalSearch(getDb(c.env), c.get('user').businessId, q));
});

export const chatRoutes = new Hono<AppBindings>();

chatRoutes.get('/messages/:id/audio', async (c) => {
  const audio = await messageAudio(
    getDb(c.env),
    { businessId: c.get('user').businessId },
    c.req.param('id'),
    Date.now(),
  );
  return audio ?? c.json({ error: 'not_found' }, 404);
});

chatRoutes.get('/unread', async (c) => {
  return c.json(await unreadOverview(getDb(c.env), c.get('user').businessId, Date.now()));
});
