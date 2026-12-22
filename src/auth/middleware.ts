import { getCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { sessionUser } from './service';

export const SESSION_COOKIE = 'rodek_session';

/** Requires a valid dispatcher session; puts the user (and so the business/tenant) in the context. */
export const requireSession = createMiddleware<AppBindings>(async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE);
  const user = token ? await sessionUser(getDb(c.env.DB), token, Date.now()) : null;
  if (!user) return c.json({ error: 'unauthenticated' }, 401);
  c.set('user', user);
  return next();
});

/** Mutations from a browser are accepted only from the site itself (extra defence on top of SameSite=Lax). */
export const sameOriginOnly = createMiddleware<AppBindings>(async (c, next) => {
  const origin = c.req.header('origin');
  if (origin && c.req.method !== 'GET' && new URL(origin).host !== new URL(c.req.url).host) {
    return c.json({ error: 'bad_origin' }, 403);
  }
  return next();
});
