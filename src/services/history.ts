import { and, desc, eq, gte, lt } from 'drizzle-orm';
import type { z } from 'zod';
import type { historyQuery } from '../domain/validation';
import type { AppDb } from '../db/client';
import { orders } from '../db/schema';
import { DAY, startOfLocalDay } from '../lib/time';
import { loadContext, toOrderDto } from './order-dto';

type Query = z.infer<typeof historyQuery>;

function periodRange(period: Query['period'], now: number): { from: number; to: number } {
  const today = startOfLocalDay(now);
  if (period === 'today') return { from: today, to: Infinity };
  if (period === 'yesterday') return { from: today - DAY, to: today };
  if (period === '7d') return { from: today - 6 * DAY, to: Infinity };
  return { from: 0, to: Infinity };
}

const norm = (s: string): string => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Delivered (or failed) orders of the business, newest first, filtered by period, courier and free text. */
export async function historyFor(db: AppDb, businessId: string, query: Query, now: number) {
  const { from, to } = periodRange(query.period, now);
  const closedAt = query.status === 'failed' ? orders.failedAt : orders.deliveredAt;
  const rows = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.businessId, businessId),
        eq(orders.status, query.status),
        gte(closedAt, from),
        Number.isFinite(to) ? lt(closedAt, to) : undefined,
        query.courierId ? eq(orders.courierId, query.courierId) : undefined,
      ),
    )
    .orderBy(desc(closedAt))
    .limit(500)
    .all();
  const ctx = await loadContext(db, businessId);
  const needle = norm(query.q);
  return rows
    .map((o) => ({
      ...toOrderDto(o, ctx, now),
      receivedBy: o.receivedBy,
      deliveredAt: o.deliveredAt ?? o.failedAt,
      distanceM: o.distanceM,
      durationMin: Math.max(
        1,
        Math.round(((o.deliveredAt ?? o.failedAt ?? now) - o.createdAt) / 60_000),
      ),
    }))
    .filter(
      (o) =>
        !needle ||
        norm(
          [o.label, o.customer, o.courier?.name ?? '', o.store.name, o.address].join(' '),
        ).includes(needle),
    );
}

export type HistoryItem = Awaited<ReturnType<typeof historyFor>>[number];

/** Spreadsheet formula injection: cells that start with these are prefixed so they stay text. */
export const csvCell = (value: string | number): string => {
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function historyCsv(items: readonly HistoryItem[]): string {
  const header = [
    'order',
    'delivered_at',
    'customer',
    'courier',
    'store',
    'region',
    'address',
    'duration_min',
    'distance_km',
    'received_by',
  ];
  const rows = items.map((o) =>
    [
      o.label,
      o.deliveredAt ? new Date(o.deliveredAt).toISOString() : '',
      o.customer,
      o.courier?.name ?? '',
      o.store.name,
      o.regionName,
      o.address,
      o.durationMin,
      o.distanceM === null ? '' : (o.distanceM / 1000).toFixed(1),
      o.receivedBy,
    ]
      .map(csvCell)
      .join(','),
  );
  return [header.join(','), ...rows].join('\n') + '\n';
}
