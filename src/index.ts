import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { requireSession, requireWrite, sameOriginOnly, SESSION_COOKIE } from './auth/middleware';
import { sessionUser } from './auth/service';
import { getDb } from './db/client';
import { isDemo } from './demo';
import { ensureDemoSeeded } from './seed/runtime';
import type { AppBindings, Env } from './env';
import { purge, retentionDays } from './jobs/retention';
import { flushWebhooks } from './services/webhooks-out';
import { syncProviders } from './risk/sync';
import { openSocket } from './live/notify';
import { accountRoutes } from './routes/account';
import { alertRoutes } from './routes/alerts';
import { authRoutes } from './routes/auth';
import { brandingRoutes } from './routes/branding';
import { cityRoutes } from './routes/city';
import { configRoutes } from './routes/config';
import { courierAppRoutes } from './routes/courier-app';
import { courierRoutes } from './routes/couriers';
import { geocodeRoutes } from './routes/geocode';
import { integrationRoutes } from './routes/integrations';
import { reportRoutes } from './routes/reports';
import { chatRoutes, searchRoutes, settingsRoutes, storeRoutes, teamRoutes } from './routes/org';
import { labelRoutes, orderLabelRoutes } from './routes/labels';
import { orderRoutes } from './routes/orders';
import { paymentRoutes } from './routes/payments';
import { planningRoutes } from './routes/planning';
import { proposalRoutes } from './routes/proposals';
import { detourRoutes, riskPlanningRoutes, riskRoutes } from './routes/risk';
import { seoRoutes } from './routes/seo';
import { pairPublicRoutes, trackingRoutes } from './routes/tracking';
import { webhookRoutes } from './routes/webhooks';

export { LiveHub } from './live/hub';
export { DemoDatabase } from './db/demo-database';

export const app = new Hono<AppBindings>();

app.use('*', async (c, next) => {
  // D1 deployments with the demo flag seed through the database control row; the Durable Object
  // variant serializes its own seed and daily reset inside the object before answering queries.
  if (isDemo(c.env) && c.env.DB) await ensureDemoSeeded(getDb(c.env), c.env, Date.now());
  return next();
});

app.on('GET', ['/health', '/api/health'], (c) => c.json({ ok: true }));
app.route('/', seoRoutes);
app.use('/api/*', sameOriginOnly);
// Order events queued by a write leave right after its response.
app.use('/api/*', async (c, next) => {
  await next();
  if (c.req.method === 'GET') return;
  let context: { waitUntil(promise: Promise<unknown>): void };
  try {
    context = c.executionCtx;
  } catch {
    return; // Direct calls in tests have no execution context.
  }
  context.waitUntil(flushWebhooks(getDb(c.env), c.env));
});
app.route('/api/city', cityRoutes);
app.route('/api/config', configRoutes);
app.route('/api/auth', authRoutes);
// Provider webhooks prove themselves with signatures, not sessions.
app.route('/api/webhooks', webhookRoutes);
// The courier app has its own credential (device token), so it sits outside the dispatcher session.
app.route('/api/courier', courierAppRoutes);
// Public customer tracking and pairing lookup need no session.
app.route('/api/track', trackingRoutes);
app.route('/api/pair', pairPublicRoutes);

// Everything below needs a dispatcher session and only touches that business's data.
app.use('/api/*', requireSession);
app.use('/api/*', requireWrite);
app.route('/api/account', accountRoutes);
app.route('/api/orders', orderRoutes);
app.route('/api/orders', orderLabelRoutes);
app.route('/api/labels', labelRoutes);
app.route('/api/couriers', courierRoutes);
app.route('/api/payments', paymentRoutes);
app.route('/api/geocode', geocodeRoutes);
app.route('/api/alerts', alertRoutes);
app.route('/api/routes', planningRoutes);
app.route('/api/proposals', proposalRoutes);
app.route('/api/routes', riskPlanningRoutes);
app.route('/api/risk', riskRoutes);
app.route('/api/detours', detourRoutes);
app.route('/api/stores', storeRoutes);
app.route('/api/team', teamRoutes);
app.route('/api/settings', settingsRoutes);
app.route('/api/settings/label-branding', brandingRoutes);
app.route('/api/search', searchRoutes);
app.route('/api/integrations', integrationRoutes);
app.route('/api/reports', reportRoutes);
app.route('/api/chat', chatRoutes);
app.get('/api/live', (c) => {
  if (c.req.header('upgrade') !== 'websocket') return c.json({ error: 'websocket_required' }, 426);
  return openSocket(c.env, c.get('user').businessId, c.req.raw);
});
app.notFound((c) => c.json({ error: 'not_found' }, 404));

const RISK_CRON = '*/10 * * * *';

// Addresses of the previous web front end keep working.
const LEGACY_PATHS: Record<string, string> = {
  '/painel': '/app',
  '/painel.html': '/app',
  '/historico.html': '/app?panel=history',
  '/equipe.html': '/app?panel=team',
  '/entrar.html': '/login',
};

// The web app is one static bundle; only the Command Center needs a session before it is served.
app.get('/*', async (c) => {
  const url = new URL(c.req.url);
  const legacy = LEGACY_PATHS[url.pathname];
  if (legacy) return c.redirect(legacy, 302);
  if (url.pathname === '/app' || url.pathname.startsWith('/app/')) {
    const token = getCookie(c, SESSION_COOKIE);
    const user = token ? await sessionUser(getDb(c.env), token, Date.now()) : null;
    if (!user)
      return c.redirect(`/login?next=${encodeURIComponent(url.pathname + url.search)}`, 302);
    return c.env.ASSETS.fetch(new Request(new URL('/', url), c.req.raw));
  }
  return c.env.ASSETS.fetch(c.req.raw);
});

export default {
  fetch: app.fetch,
  async scheduled(event, env) {
    // Two triggers (wrangler.toml): the frequent one feeds the risk data, the daily one cleans up.
    const now = Date.now();
    if (event.cron === RISK_CRON) {
      await flushWebhooks(getDb(env), env, now);
      await syncProviders(getDb(env), env, now);
      return;
    }
    await purge(getDb(env), retentionDays(env.POSITION_RETENTION_DAYS), now);
  },
} satisfies ExportedHandler<Env>;
