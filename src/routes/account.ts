import { Hono } from 'hono';
import { deleteCookie } from 'hono/cookie';
import { SESSION_COOKIE } from '../auth/middleware';
import { isDemoAccount } from '../demo';
import { getDb } from '../db/client';
import { deleteAccountInput } from '../domain/validation';
import type { AppBindings } from '../env';
import { allow } from '../lib/rate-limit';
import { deleteAccount, exportAccount } from '../services/account';
import { MINUTE } from '../lib/time';
import { readBody } from './http';

export const accountRoutes = new Hono<AppBindings>();

const DELETE_LIMIT = { max: 5, windowMs: 15 * MINUTE };

accountRoutes.get('/export', async (c) => {
  const data = await exportAccount(getDb(c.env), c.get('user').businessId, Date.now());
  return c.json(data, 200, {
    'content-disposition': 'attachment; filename="rotanow-export.json"',
  });
});

accountRoutes.post('/delete', async (c) => {
  const user = c.get('user');
  if (isDemoAccount(c.env, user.email)) return c.json({ error: 'demo_forbidden' }, 403);
  const body = await readBody(c, deleteAccountInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env);
  if (!(await allow(db, { key: `delete:${user.userId}`, ...DELETE_LIMIT }, Date.now())))
    return c.json({ error: 'too_many_attempts' }, 429);
  const result = await deleteAccount(db, user, body.data.password);
  // 422, not 401: the session is still valid, only the confirmation password was wrong.
  if (result !== 'ok') return c.json({ error: result }, 422);
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.json({ ok: true });
});
