import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { getDb } from '../db/client';
import { PRINTER_PORT, hostKind, isPrinterPort } from '../domain/printer-address';
import type { AppBindings } from '../env';
import { isDemo } from '../demo';
import { allow } from '../lib/rate-limit';
import { MAX_BATCH, labelsFor, type LabelSelection } from '../services/labels';
import { identifyPrinter, sendToPrinter } from '../services/printer';
import { LABEL_LANGS } from '../services/zpl';
import { readBody } from './http';

export const labelOptions = z.object({
  size: z.enum(['100x150', '100x50']).default('100x150'),
  lang: z.enum(LABEL_LANGS).default('en'),
  includeLogo: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .optional(),
});

const selected = labelOptions.extend({
  orderIds: z.array(z.string().uuid()).min(1).max(MAX_BATCH).optional(),
  courierId: z.string().uuid().optional(),
});
const oneSelection = (v: { orderIds?: unknown; courierId?: unknown }) =>
  (v.orderIds === undefined) !== (v.courierId === undefined);
const batch = selected.refine(oneSelection, { message: 'invalid_data' });

const target = z.object({
  host: z.string().trim().max(15),
  port: z.number().int().default(PRINTER_PORT),
});
const networkPrint = selected.merge(target).refine(oneSelection, { message: 'invalid_data' });

/** Connection tests and prints together, per business: enough for a desk, too slow to scan. */
const PRINTER_LIMIT = { max: 20, windowMs: 60_000 };

export const labelRoutes = new Hono<AppBindings>();

const labelsOf = (
  c: Context<AppBindings>,
  selection: LabelSelection,
  o: z.infer<typeof labelOptions>,
) => labelsFor(getDb(c.env), c.get('user').businessId, selection, o);

const zplFile = (c: Context<AppBindings>, zpl: string, name: string) =>
  c.body(zpl, 200, {
    'content-type': 'text/plain; charset=utf-8',
    'content-disposition': `attachment; filename="${name}.zpl"`,
    'cache-control': 'no-store',
  });

/** Mounted under /api/orders: one label. */
export const orderLabelRoutes = new Hono<AppBindings>();

for (const path of ['/:id/label', '/:id/label.zpl'] as const)
  orderLabelRoutes.get(path, async (c) => {
    const parsed = labelOptions.safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: 'invalid_data' }, 400);
    const [label] = await labelsOf(c, { orderIds: [c.req.param('id')] }, parsed.data);
    if (!label) return c.json({ error: 'not_found' }, 404);
    return path.endsWith('.zpl')
      ? zplFile(c, label.zpl, `${label.orderLabel}-${label.size}`)
      : c.json({ labels: [label] });
  });

for (const path of ['/batch', '/batch.zpl'] as const)
  labelRoutes.post(path, async (c) => {
    const body = await readBody(c, batch);
    if ('response' in body) return body.response;
    const labels = await labelsOf(c, body.data, body.data);
    if (labels.length === 0) return c.json({ error: 'not_found' }, 404);
    return path.endsWith('.zpl')
      ? zplFile(c, labels.map((l) => l.zpl).join(''), `labels-${labels.length}-${body.data.size}`)
      : c.json({ labels });
  });

/** The ready refusal for an address the server must not or cannot reach; null when it may. */
async function refusal(c: Context<AppBindings>, host: string, port: number) {
  const kind = hostKind(host);
  if (!isPrinterPort(port) || kind === 'blocked') return c.json({ error: 'printer_invalid' }, 400);
  if (kind === 'loopback' && c.env.PRINTER_TEST_LOOPBACK !== '1')
    return c.json({ error: 'printer_invalid' }, 400);
  if (kind === 'private' && c.env.PRINTER_ALLOW_PRIVATE !== '1')
    return c.json({ error: 'printer_private' }, 400);
  // The public demo signs anyone in: it never prints on somebody's printer over the internet.
  if (kind === 'public' && isDemo(c.env)) return c.json({ error: 'demo_forbidden' }, 403);
  const key = `printer:${c.get('user').businessId}`;
  if (!(await allow(getDb(c.env), { key, ...PRINTER_LIMIT }, Date.now())))
    return c.json({ error: 'too_many_attempts' }, 429);
  return null;
}

labelRoutes.post('/test-printer', async (c) => {
  const body = await readBody(c, target);
  if ('response' in body) return body.response;
  const refused = await refusal(c, body.data.host, body.data.port);
  if (refused) return refused;
  try {
    return c.json({ ok: true, model: await identifyPrinter(body.data) });
  } catch {
    return c.json({ error: 'printer_unreachable' }, 502);
  }
});

/** The ZPL is always built here from the loads asked for: the client only chooses which. */
labelRoutes.post('/print-network', async (c) => {
  const body = await readBody(c, networkPrint);
  if ('response' in body) return body.response;
  const refused = await refusal(c, body.data.host, body.data.port);
  if (refused) return refused;
  const labels = await labelsOf(c, body.data, body.data);
  if (labels.length === 0) return c.json({ error: 'not_found' }, 404);
  try {
    await sendToPrinter(body.data, labels.map((l) => l.zpl).join(''));
  } catch {
    return c.json({ error: 'printer_unreachable' }, 502);
  }
  return c.json({ ok: true, count: labels.length });
});
