import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { ACTIVE_STATUSES, isActive, type StoredStatus } from '../domain/orders';
import type { AppDb } from '../db/client';
import { alerts, couriers, orders } from '../db/schema';
import type { Env } from '../env';
import { newId } from '../lib/crypto';
import { MINUTE } from '../lib/time';
import { notify } from '../live/notify';
import { assignOrder, findOrder } from './orders';

export type AlertType =
  | 'sla_risk'
  | 'late'
  | 'geofence'
  | 'courier_stopped'
  | 'infeasible_window'
  | 'detour'
  | 'gps_fraud';

export type AlertRow = typeof alerts.$inferSelect;

export interface AlertDto {
  id: string;
  businessId: string;
  orderId: string | null;
  courierId: string | null;
  type: AlertType;
  severity: string;
  message: string;
  data: Record<string, unknown>;
  status: string;
  createdAt: number;
  updatedAt: number;
  acknowledgedAt: number | null;
  acknowledgedBy: string | null;
  resolvedAt: number | null;
}

export function toAlertDto(row: AlertRow): AlertDto {
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(row.data) as Record<string, unknown>;
  } catch {
    data = {};
  }
  return {
    id: row.id,
    businessId: row.businessId,
    orderId: row.orderId,
    courierId: row.courierId,
    type: row.type as AlertType,
    severity: row.severity,
    message: row.message,
    data,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    acknowledgedAt: row.acknowledgedAt,
    acknowledgedBy: row.acknowledgedBy,
    resolvedAt: row.resolvedAt,
  };
}

export interface CreateAlertInput {
  orderId?: string | null;
  courierId?: string | null;
  type: AlertType;
  severity?: 'info' | 'warning' | 'critical';
  message: string;
  data?: Record<string, unknown>;
  dedupeKey: string;
}

/** Creates an actionable alert once per dedupe key while it remains open/acknowledged. */
export async function createAlert(
  db: AppDb,
  env: Env,
  businessId: string,
  input: CreateAlertInput,
  now: number,
): Promise<{ alert: AlertDto; created: boolean }> {
  const existing = await db
    .select()
    .from(alerts)
    .where(
      and(
        eq(alerts.businessId, businessId),
        eq(alerts.dedupeKey, input.dedupeKey),
        ne(alerts.status, 'resolved'),
      ),
    )
    .get();
  if (existing) {
    await db
      .update(alerts)
      .set({ message: input.message, data: JSON.stringify(input.data ?? {}), updatedAt: now })
      .where(eq(alerts.id, existing.id));
    const refreshed = await db.select().from(alerts).where(eq(alerts.id, existing.id)).get();
    return { alert: toAlertDto(refreshed ?? existing), created: false };
  }
  const row: typeof alerts.$inferInsert = {
    id: newId(),
    businessId,
    orderId: input.orderId ?? null,
    courierId: input.courierId ?? null,
    type: input.type,
    severity: input.severity ?? (input.type === 'late' ? 'critical' : 'warning'),
    message: input.message,
    data: JSON.stringify(input.data ?? {}),
    status: 'open',
    dedupeKey: input.dedupeKey,
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(alerts).values(row);
  const alert = toAlertDto(row as AlertRow);
  await notify(env, businessId, {
    type: 'alert',
    alert: alert as unknown as Record<string, unknown>,
  });
  return { alert, created: true };
}

export async function resolveOrderAlerts(
  db: AppDb,
  businessId: string,
  orderId: string,
  now: number,
): Promise<void> {
  await db
    .update(alerts)
    .set({ status: 'resolved', resolvedAt: now, updatedAt: now })
    .where(
      and(
        eq(alerts.businessId, businessId),
        eq(alerts.orderId, orderId),
        ne(alerts.status, 'resolved'),
      ),
    );
}

export async function listAlerts(
  db: AppDb,
  businessId: string,
  filters: { status?: string; type?: string } = {},
) {
  const rows = await db
    .select()
    .from(alerts)
    .where(
      and(
        eq(alerts.businessId, businessId),
        filters.status ? eq(alerts.status, filters.status) : undefined,
        filters.type ? eq(alerts.type, filters.type) : undefined,
      ),
    )
    .orderBy(desc(alerts.createdAt))
    .limit(300)
    .all();
  return rows.map(toAlertDto);
}

export async function acknowledgeAlert(
  db: AppDb,
  env: Env,
  businessId: string,
  alertId: string,
  userId: string,
  now: number,
): Promise<AlertDto | null> {
  const row = await db
    .select()
    .from(alerts)
    .where(and(eq(alerts.id, alertId), eq(alerts.businessId, businessId)))
    .get();
  if (!row) return null;
  if (row.status === 'resolved') return toAlertDto(row);
  await db
    .update(alerts)
    .set({ status: 'acknowledged', acknowledgedAt: now, acknowledgedBy: userId, updatedAt: now })
    .where(eq(alerts.id, alertId));
  const updated = await db.select().from(alerts).where(eq(alerts.id, alertId)).get();
  const dto = toAlertDto(updated ?? row);
  await notify(env, businessId, {
    type: 'alert_update',
    alert: dto as unknown as Record<string, unknown>,
  });
  return dto;
}

export type ReassignAlertResult =
  | { ok: true; alert: AlertDto; orderId: string; previousCourierId: string | null }
  | {
      ok: false;
      error:
        | 'not_found'
        | 'no_order'
        | 'invalid_state'
        | 'conflict'
        | 'courier_unavailable'
        | 'courier_busy';
    };

/** Reassigns the alert's order to another courier and resolves the alert. */
export async function reassignAlert(
  db: AppDb,
  env: Env,
  businessId: string,
  alertId: string,
  courierId: string,
  now: number,
): Promise<ReassignAlertResult> {
  const row = await db
    .select()
    .from(alerts)
    .where(and(eq(alerts.id, alertId), eq(alerts.businessId, businessId)))
    .get();
  if (!row) return { ok: false, error: 'not_found' };
  if (!row.orderId) return { ok: false, error: 'no_order' };
  const order = await findOrder(db, businessId, row.orderId);
  if (!order) return { ok: false, error: 'not_found' };
  const previousCourierId = order.courierId;
  const result = await assignOrder(
    db,
    businessId,
    order.id,
    { courierId, expectedCourierId: order.courierId },
    now,
  );
  if (result !== 'ok') return { ok: false, error: result };
  await db
    .update(alerts)
    .set({ status: 'resolved', resolvedAt: now, updatedAt: now })
    .where(eq(alerts.id, alertId));
  const updated = await db.select().from(alerts).where(eq(alerts.id, alertId)).get();
  const dto = toAlertDto(updated ?? row);
  await notify(env, businessId, { type: 'order', orderId: order.id });
  await notify(env, businessId, {
    type: 'alert_update',
    alert: dto as unknown as Record<string, unknown>,
  });
  await notify(
    env,
    businessId,
    { type: 'order_assigned', courierId, orderId: order.id, assignedAt: now },
    { channels: ['courier'], courierId },
  );
  if (previousCourierId && previousCourierId !== courierId)
    await notify(
      env,
      businessId,
      { type: 'order_canceled', courierId: previousCourierId, orderId: order.id },
      { channels: ['courier'], courierId: previousCourierId },
    );
  return { ok: true, alert: dto, orderId: order.id, previousCourierId };
}

/** Emits SLA risk/late alerts from an updated ETA. */
export async function evaluateOrderSla(
  db: AppDb,
  env: Env,
  order: {
    id: string;
    businessId: string;
    number: number;
    status: string;
    dueAt: number;
    courierId: string | null;
  },
  etaAt: number | null,
  now: number,
): Promise<'sla_risk' | 'late' | 'on_time'> {
  if (!isActive(order.status as StoredStatus)) return 'on_time';
  const lateMin = now > order.dueAt ? Math.ceil((now - order.dueAt) / MINUTE) : 0;
  if (now > order.dueAt) {
    await db.update(orders).set({ slaState: 'late' }).where(eq(orders.id, order.id));
    await createAlert(
      db,
      env,
      order.businessId,
      {
        orderId: order.id,
        courierId: order.courierId,
        type: 'late',
        severity: 'critical',
        message: `Pedido R-${order.number} atrasado há ${lateMin} min`,
        data: { lateMin, etaAt, dueAt: order.dueAt },
        dedupeKey: `late:${order.id}`,
      },
      now,
    );
    return 'late';
  }
  if (etaAt !== null && etaAt > order.dueAt) {
    const riskMin = Math.max(1, Math.ceil((etaAt - order.dueAt) / MINUTE));
    await db.update(orders).set({ slaState: 'sla_risk' }).where(eq(orders.id, order.id));
    await createAlert(
      db,
      env,
      order.businessId,
      {
        orderId: order.id,
        courierId: order.courierId,
        type: 'sla_risk',
        severity: 'warning',
        message: `Risco de atraso de ${riskMin} min no pedido R-${order.number}`,
        data: { riskMin, etaAt, dueAt: order.dueAt },
        dedupeKey: `sla_risk:${order.id}`,
      },
      now,
    );
    return 'sla_risk';
  }
  await db.update(orders).set({ slaState: 'on_time' }).where(eq(orders.id, order.id));
  return 'on_time';
}

/** Scans active orders and couriers, persisting SLA and stopped-courier exceptions. */
export async function scanAlerts(
  db: AppDb,
  env: Env,
  businessId: string,
  now: number,
): Promise<{ created: number; alerts: AlertDto[] }> {
  const active = await db
    .select()
    .from(orders)
    .where(and(eq(orders.businessId, businessId), inArray(orders.status, ACTIVE_STATUSES)))
    .all();
  const createdAlerts: AlertDto[] = [];
  for (const order of active) {
    const result = await evaluateOrderSla(db, env, order, order.etaAt, now);
    const existingState = order.slaState;
    if (result !== 'on_time' && existingState !== result) {
      const latest = await db
        .select()
        .from(alerts)
        .where(
          and(
            eq(alerts.businessId, businessId),
            eq(alerts.orderId, order.id),
            eq(alerts.type, result),
            ne(alerts.status, 'resolved'),
          ),
        )
        .get();
      if (latest) createdAlerts.push(toAlertDto(latest));
    }
  }
  const stoppedMinutesRaw = Number(env.COURIER_STOPPED_MINUTES);
  const stoppedMinutes =
    Number.isFinite(stoppedMinutesRaw) && stoppedMinutesRaw > 0 ? stoppedMinutesRaw : 10;
  const courierIds = [
    ...new Set(active.map((o) => o.courierId).filter((id): id is string => !!id)),
  ];
  for (const courierId of courierIds) {
    const courier = await db
      .select()
      .from(couriers)
      .where(and(eq(couriers.id, courierId), eq(couriers.businessId, businessId)))
      .get();
    if (!courier || courier.state !== 'active') continue;
    const mine = active.filter((o) => o.courierId === courierId);
    const lastSeen = courier.lastSeenAt;
    if (lastSeen !== null && now - lastSeen < stoppedMinutes * MINUTE) continue;
    const order = mine[0];
    if (!order) continue;
    const result = await createAlert(
      db,
      env,
      businessId,
      {
        orderId: order.id,
        courierId,
        type: 'courier_stopped',
        severity: 'warning',
        message: `Entregador ${courier.name} sem sinal há mais de ${stoppedMinutes} min`,
        data: { lastSeenAt: lastSeen, stoppedMinutes, orderId: order.id },
        dedupeKey: `courier_stopped:${courierId}:${order.id}`,
      },
      now,
    );
    if (result.created) createdAlerts.push(result.alert);
  }
  return { created: createdAlerts.length, alerts: createdAlerts };
}

/** Counts open alerts for a business (used by order list). */
export async function openAlertCount(db: AppDb, businessId: string): Promise<number> {
  const row = await db
    .select({ n: sql<number>`count(*)` })
    .from(alerts)
    .where(and(eq(alerts.businessId, businessId), eq(alerts.status, 'open')))
    .get();
  return row?.n ?? 0;
}
