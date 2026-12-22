import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { MAX_BATCH, labelsFor, type LabelSelection } from '../services/labels';
import { LABEL_LANGS } from '../services/zpl';
import { readBody } from './http';

const options = z.object({
  size: z.enum(['100x150', '100x50']).default('100x150'),
  lang: z.enum(LABEL_LANGS).default('en'),
  includeLogo: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .optional(),
});

const batch = options
  .extend({
    orderIds: z.array(z.string().uuid()).min(1).max(MAX_BATCH).optional(),
    courierId: z.string().uuid().optional(),
  })
  .refine((v) => (v.orderIds === undefined) !== (v.courierId === undefined), {
    message: 'invalid_data',
  });

export const labelRoutes = new Hono<AppBindings>();

const labelsOf = (c: Context<AppBindings>, selection: LabelSelection, o: z.infer<typeof options>) =>
  labelsFor(getDb(c.env.DB), c.get('user').businessId, selection, o);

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
    const parsed = options.safeParse(c.req.query());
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
