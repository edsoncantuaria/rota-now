import { Hono } from 'hono';
import { z } from 'zod';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { performanceCsv, performanceReport, REPORT_PERIODS } from '../services/reports';

export const reportRoutes = new Hono<AppBindings>();

const query = z.object({ period: z.enum(REPORT_PERIODS).default('7d') });

reportRoutes.get('/performance', async (c) => {
  const parsed = query.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: 'invalid_data' }, 400);
  return c.json(
    await performanceReport(
      getDb(c.env),
      c.get('user').businessId,
      parsed.data.period,
      Date.now(),
    ),
  );
});

reportRoutes.get('/performance.csv', async (c) => {
  const parsed = query.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: 'invalid_data' }, 400);
  const report = await performanceReport(
    getDb(c.env),
    c.get('user').businessId,
    parsed.data.period,
    Date.now(),
  );
  return c.body(performanceCsv(report), 200, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': 'attachment; filename="rotanow-performance.csv"',
  });
});
