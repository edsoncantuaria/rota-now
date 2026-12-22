/* Punctuality, utilization and failures per driver, computed from orders and their timeline. */
import { and, eq, gte, inArray, isNotNull, or } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { couriers, orderEvents, orders } from '../db/schema';
import { DAY, HOUR, startOfLocalDay } from '../lib/time';
import { csvCell } from './history';

export const REPORT_PERIODS = ['today', '7d', '30d'] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

const DAYS: Record<ReportPeriod, number> = { today: 1, '7d': 7, '30d': 30 };

export interface Span {
  from: number;
  to: number;
}

/** Total time covered by the spans, counting overlaps once. */
export function coveredMs(spans: readonly Span[]): number {
  let total = 0;
  let end = -Infinity;
  for (const span of [...spans].sort((a, b) => a.from - b.from)) {
    if (span.to <= end) continue;
    total += span.to - Math.max(span.from, end);
    end = span.to;
  }
  return total;
}

/**
 * Time with at least one load in hand, over the working span of each day (first assignment to
 * last closure). Availability is not recorded, so nothing outside that span is assumed.
 */
export function utilization(spans: readonly Span[]): { busyMs: number; spanMs: number } {
  const days = new Map<number, Span[]>();
  for (const span of spans) {
    const day = startOfLocalDay(span.from);
    days.set(day, [...(days.get(day) ?? []), span]);
  }
  let busyMs = 0;
  let spanMs = 0;
  for (const list of days.values()) {
    busyMs += coveredMs(list);
    spanMs += Math.max(...list.map((s) => s.to)) - Math.min(...list.map((s) => s.from));
  }
  return { busyMs, spanMs };
}

const percent = (part: number, whole: number): number | null =>
  whole > 0 ? Math.round((part / whole) * 100) : null;

export async function performanceReport(
  db: AppDb,
  businessId: string,
  period: ReportPeriod,
  now: number,
) {
  const from = startOfLocalDay(now) - (DAYS[period] - 1) * DAY;
  const [delivered, failures, fleet] = await Promise.all([
    db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.businessId, businessId),
          eq(orders.status, 'delivered'),
          isNotNull(orders.deliveredAt),
          gte(orders.deliveredAt, from),
        ),
      )
      .all(),
    // From the timeline, so a failure still counts after the load is rescheduled.
    db
      .select({
        orderId: orderEvents.orderId,
        courierId: orderEvents.courierId,
        at: orderEvents.at,
        detail: orderEvents.detail,
      })
      .from(orderEvents)
      .innerJoin(orders, eq(orders.id, orderEvents.orderId))
      .where(
        and(
          eq(orders.businessId, businessId),
          eq(orderEvents.type, 'failed'),
          gte(orderEvents.at, from),
        ),
      )
      .all(),
    db.select().from(couriers).where(eq(couriers.businessId, businessId)).all(),
  ]);
  const failedIds = failures.map((f) => f.orderId);
  const assigned = failedIds.length
    ? await db
        .select({ orderId: orderEvents.orderId, at: orderEvents.at })
        .from(orderEvents)
        .where(
          and(
            inArray(orderEvents.orderId, failedIds.slice(0, 90)),
            or(eq(orderEvents.type, 'assigned'), eq(orderEvents.type, 'reassigned')),
          ),
        )
        .all()
    : [];

  const onTime = (o: (typeof delivered)[number]) => (o.deliveredAt ?? 0) <= o.dueAt;
  const ids = new Set(
    [...delivered.map((o) => o.courierId), ...failures.map((f) => f.courierId)].filter(
      (id): id is string => id !== null,
    ),
  );
  const drivers = [...ids].map((id) => {
    const courier = fleet.find((c) => c.id === id);
    const done = delivered.filter((o) => o.courierId === id);
    const failed = failures.filter((f) => f.courierId === id);
    const spans: Span[] = [
      ...done.flatMap((o) =>
        o.assignedAt ? [{ from: o.assignedAt, to: o.deliveredAt as number }] : [],
      ),
      ...failed.flatMap((f) => {
        const start = assigned
          .filter((a) => a.orderId === f.orderId && a.at <= f.at)
          .reduce((latest, a) => Math.max(latest, a.at), 0);
        return start ? [{ from: start, to: f.at }] : [];
      }),
    ];
    const { busyMs, spanMs } = utilization(spans);
    const minutes = done.flatMap((o) =>
      o.assignedAt ? [((o.deliveredAt as number) - o.assignedAt) / 60_000] : [],
    );
    return {
      courierId: id,
      name: courier?.name ?? '',
      vehicle: courier?.vehicle ?? '',
      delivered: done.length,
      failed: failed.length,
      onTime: done.filter(onTime).length,
      onTimePct: percent(done.filter(onTime).length, done.length),
      avgMinutes: minutes.length
        ? Math.round(minutes.reduce((a, b) => a + b, 0) / minutes.length)
        : null,
      busyHours: Math.round((busyMs / HOUR) * 10) / 10,
      utilizationPct: percent(busyMs, spanMs),
      distanceM: done.reduce((sum, o) => sum + (o.distanceM ?? 0), 0),
    };
  });
  drivers.sort((a, b) => b.delivered - a.delivered || a.name.localeCompare(b.name));
  return {
    period,
    from,
    totals: {
      delivered: delivered.length,
      failed: failures.length,
      onTimePct: percent(delivered.filter(onTime).length, delivered.length),
      distanceM: delivered.reduce((sum, o) => sum + (o.distanceM ?? 0), 0),
    },
    drivers,
  };
}

export type PerformanceReport = Awaited<ReturnType<typeof performanceReport>>;

export function performanceCsv(report: PerformanceReport): string {
  const header = [
    'driver',
    'vehicle',
    'delivered',
    'failed',
    'on_time',
    'on_time_pct',
    'avg_minutes',
    'busy_hours',
    'utilization_pct',
    'distance_km',
  ];
  const rows = report.drivers.map((d) =>
    [
      d.name,
      d.vehicle,
      d.delivered,
      d.failed,
      d.onTime,
      d.onTimePct ?? '',
      d.avgMinutes ?? '',
      d.busyHours,
      d.utilizationPct ?? '',
      (d.distanceM / 1000).toFixed(1),
    ]
      .map(csvCell)
      .join(','),
  );
  return [header.join(','), ...rows].join('\n') + '\n';
}
