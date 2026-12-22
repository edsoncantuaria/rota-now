import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { SESSION_COOKIE } from '../auth/middleware';
import {
  SESSION_TTL,
  demoLogin,
  authMax,
  forgotInput,
  login,
  loginInput,
  logout,
  register,
  registerInput,
  REGISTER_WINDOW,
  requestReset,
  RESET_WINDOW,
  resetInput,
  resetPassword,
  sessionUser,
} from '../auth/service';
import { getDb } from '../db/client';
import { isDemo } from '../demo';
import type { AppBindings } from '../env';
import { allow } from '../lib/rate-limit';
import { clientIp, readBody } from './http';

export const authRoutes = new Hono<AppBindings>();

function startCookie(c: Parameters<typeof setCookie>[0], token: string): void {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL / 1000,
  });
}

authRoutes.post('/register', async (c) => {
  const body = await readBody(c, registerInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env);
  const now = Date.now();
  if (
    !(await allow(
      db,
      { key: `register:${clientIp(c)}`, max: authMax(c.env), windowMs: REGISTER_WINDOW },
      now,
    ))
  )
    return c.json({ error: 'too_many_attempts' }, 429);
  const result = await register(db, body.data, now);
  if ('error' in result) return c.json({ error: result.error }, 409);
  startCookie(c, result.token);
  return c.json({ ok: true }, 201);
});

authRoutes.post('/login', async (c) => {
  const body = await readBody(c, loginInput);
  if ('response' in body) return body.response;
  const result = await login(getDb(c.env), body.data, clientIp(c), Date.now());
  if ('error' in result)
    return c.json({ error: result.error }, result.error === 'too_many_attempts' ? 429 : 401);
  startCookie(c, result.token);
  return c.json({ ok: true });
});

/** One-click demo sign-in: enabled only when the deployment sets SEED_DEMO=1. */
authRoutes.post('/demo', async (c) => {
  if (!isDemo(c.env)) return c.json({ error: 'not_found' }, 404);
  const result = await demoLogin(getDb(c.env), Date.now());
  if ('error' in result) return c.json({ error: result.error }, 503);
  startCookie(c, result.token);
  return c.json({ ok: true });
});

authRoutes.post('/logout', async (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) await logout(getDb(c.env), token);
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.json({ ok: true });
});

authRoutes.post('/forgot', async (c) => {
  const body = await readBody(c, forgotInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env);
  const now = Date.now();
  if (
    !(await allow(
      db,
      { key: `reset:${clientIp(c)}`, max: authMax(c.env), windowMs: RESET_WINDOW },
      now,
    ))
  )
    return c.json({ error: 'too_many_attempts' }, 429);
  const sent = await requestReset(db, c.env, body.data.email, now);
  return sent ? c.json({ ok: true }) : c.json({ error: 'email_unavailable' }, 503);
});

authRoutes.post('/reset', async (c) => {
  if (isDemo(c.env)) return c.json({ error: 'demo_forbidden' }, 403);
  const body = await readBody(c, resetInput);
  if ('response' in body) return body.response;
  const result = await resetPassword(getDb(c.env), body.data, Date.now());
  return result === 'ok' ? c.json({ ok: true }) : c.json({ error: result }, 400);
});

/** Session state without requiring login: the sign-in page uses it to skip itself when already signed in. */
authRoutes.get('/session', async (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  const user = token ? await sessionUser(getDb(c.env), token, Date.now()) : null;
  return c.json({ signedIn: user !== null, name: user?.name ?? null, role: user?.role ?? null });
});
