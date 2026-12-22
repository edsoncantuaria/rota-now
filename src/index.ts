import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { requireSession, sameOriginOnly, SESSION_COOKIE } from './auth/middleware';
import { sessionUser } from './auth/service';
import { getDb } from './db/client';
import type { AppBindings, Env } from './env';
import { purge, retentionDays } from './jobs/retention';
import { openSocket } from './live/notify';
import { accountRoutes } from './routes/account';
import { authRoutes } from './routes/auth';
import { cityRoutes } from './routes/city';
import { courierAppRoutes } from './routes/courier-app';
import { courierRoutes } from './routes/couriers';
import { geocodeRoutes } from './routes/geocode';
import { orderRoutes } from './routes/orders';
import { paymentRoutes } from './routes/payments';
import { seoRoutes } from './routes/seo';
import { webhookRoutes } from './routes/webhooks';

export { LiveHub } from './live/hub';

export const app = new Hono<AppBindings>();

app.on('GET', ['/health', '/api/health'], (c) => c.json({ ok: true }));
app.route('/', seoRoutes);
app.use('/api/*', sameOriginOnly);
app.route('/api/city', cityRoutes);
app.route('/api/auth', authRoutes);
// Provider webhooks prove themselves with signatures, not sessions.
app.route('/api/webhooks', webhookRoutes);
// The courier app has its own credential (device token), so it sits outside the dispatcher session.
app.route('/api/courier', courierAppRoutes);

// Everything below needs a dispatcher session and only touches that business's data.
app.use('/api/*', requireSession);
app.route('/api/account', accountRoutes);
app.route('/api/orders', orderRoutes);
app.route('/api/couriers', courierRoutes);
app.route('/api/payments', paymentRoutes);
app.route('/api/geocode', geocodeRoutes);
app.get('/api/live', (c) => {
  if (c.req.header('upgrade') !== 'websocket') return c.json({ error: 'websocket_required' }, 426);
  return openSocket(c.env, c.get('user').businessId, c.req.raw);
});
app.notFound((c) => c.json({ error: 'not_found' }, 404));

// Dispatcher pages: without a session they go to sign-in before any HTML is served.
app.get('/*', async (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  const user = token ? await sessionUser(getDb(c.env.DB), token, Date.now()) : null;
  if (!user) {
    const url = new URL(c.req.url);
    return c.redirect(`/entrar.html?next=${encodeURIComponent(url.pathname + url.search)}`, 302);
  }
  return c.env.ASSETS.fetch(c.req.raw);
});

export default {
  fetch: app.fetch,
  async scheduled(_event, env) {
    await purge(getDb(env.DB), retentionDays(env.POSITION_RETENTION_DAYS), Date.now());
  },
} satisfies ExportedHandler<Env>;
