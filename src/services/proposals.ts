/* Life cycle of a route change proposal: created, answered once, or left to lapse. */
import { and, desc, eq, inArray, lte, or } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { couriers, routeProposals } from '../db/schema';
import type { Env } from '../env';
import { newId } from '../lib/crypto';
import { notify } from '../live/notify';
import { MINUTE } from '../lib/time';
import type { PlanLoad, Removal } from './route-apply';
import { latestPlan, openOrders, ordersOf } from './route-state';
import type { ChangeSummary } from './route-summary';

/** Unanswered proposals lapse and the route stays as it is. */
export const PROPOSAL_TTL_MS = 10 * MINUTE;

export type ProposalPayload =
  | {
      kind: 'add_order';
      orderId: string;
      expectedCourierId: string | null;
      released?: boolean;
      /** Alert that asked for the reassignment: closed once the load has moved. */
      alertId?: string;
    }
  | {
      kind: 'remove_order';
      orderId: string;
      removal?: Removal;
      toCourierId?: string;
      alertId?: string;
    }
  | { kind: 'plan'; planId: string; loads: PlanLoad[] }
  | { kind: 'reorder'; planId: string; stopIds: string[] };

export type ProposalStatus =
  'pending' | 'accepted' | 'declined' | 'expired' | 'canceled' | 'replaced' | 'stale';

export const DECLINE_REASONS = ['too_far', 'no_capacity', 'unsafe', 'shift_end', 'other'] as const;

export type ProposalRow = typeof routeProposals.$inferSelect;

export interface Author {
  userId: string;
  name: string;
}

/** The route the proposal was made against. */
export interface RouteBase {
  plan: string;
  orderIds: string[];
}

export async function routeBase(
  db: AppDb,
  businessId: string,
  courierId: string,
): Promise<RouteBase> {
  const [current, open] = await Promise.all([
    latestPlan(db, businessId, courierId),
    openOrders(db, businessId, courierId),
  ]);
  return {
    plan: current
      ? `${current.plan.id}:${current.plan.assignedAt}:${current.stops.map((s) => s.id).join(',')}`
      : '',
    orderIds: open.map((o) => o.id),
  };
}

/** Progress by the driver (a delivery, a failure) is expected; anything else makes it obsolete. */
export async function routeMoved(
  db: AppDb,
  businessId: string,
  courierId: string,
  base: RouteBase,
): Promise<boolean> {
  const now = await routeBase(db, businessId, courierId);
  if (now.plan !== base.plan) return true;
  if (now.orderIds.some((id) => !base.orderIds.includes(id))) return true;
  const gone = base.orderIds.filter((id) => !now.orderIds.includes(id));
  const byId = await ordersOf(db, businessId, gone);
  return gone.some((id) => {
    const order = byId.get(id);
    return (
      !order || order.courierId !== courierId || !['delivered', 'failed'].includes(order.status)
    );
  });
}

export async function announce(env: Env, row: ProposalRow): Promise<void> {
  await notify(
    env,
    row.businessId,
    { type: 'route_proposal', courierId: row.courierId, proposalId: row.id, status: row.status },
    { channels: ['dispatch', 'courier'], courierId: row.courierId },
  );
}

/** Lapsed proposals, and those of drivers no longer active, are closed before anyone reads them. */
export async function sweep(db: AppDb, env: Env, businessId: string, now: number): Promise<void> {
  const lapsed = await db
    .update(routeProposals)
    .set({ status: 'expired', respondedAt: now, respondedBy: 'system' })
    .where(
      and(
        eq(routeProposals.businessId, businessId),
        eq(routeProposals.status, 'pending'),
        lte(routeProposals.expiresAt, now),
      ),
    )
    .returning()
    .all();
  const inactive = await db
    .select({ id: couriers.id })
    .from(couriers)
    .innerJoin(routeProposals, eq(routeProposals.courierId, couriers.id))
    .where(
      and(
        eq(routeProposals.businessId, businessId),
        eq(routeProposals.status, 'pending'),
        inArray(couriers.state, ['suspended', 'removed', 'invited', 'pending_approval']),
      ),
    )
    .all();
  const closed = inactive.length
    ? await db
        .update(routeProposals)
        .set({ status: 'canceled', respondedAt: now, respondedBy: 'system' })
        .where(
          and(
            eq(routeProposals.status, 'pending'),
            inArray(
              routeProposals.courierId,
              inactive.map((c) => c.id),
            ),
          ),
        )
        .returning()
        .all()
    : [];
  for (const row of [...lapsed, ...closed]) await announce(env, row);
}

/** A newer decision about the same driver or load takes the place of what was still waiting. */
export async function replacePending(
  db: AppDb,
  env: Env,
  businessId: string,
  about: { courierId?: string; orderId?: string | null },
  now: number,
): Promise<void> {
  const matches = [
    ...(about.courierId ? [eq(routeProposals.courierId, about.courierId)] : []),
    ...(about.orderId ? [eq(routeProposals.orderId, about.orderId)] : []),
  ];
  if (matches.length === 0) return;
  const rows = await db
    .update(routeProposals)
    .set({ status: 'replaced', respondedAt: now, respondedBy: 'system' })
    .where(
      and(
        eq(routeProposals.businessId, businessId),
        eq(routeProposals.status, 'pending'),
        or(...matches),
      ),
    )
    .returning()
    .all();
  for (const row of rows) await announce(env, row);
}

export async function createProposal(
  db: AppDb,
  env: Env,
  input: {
    businessId: string;
    courierId: string;
    payload: ProposalPayload;
    summary: ChangeSummary;
    author: Author;
    now: number;
  },
): Promise<ProposalRow> {
  const { businessId, courierId, payload, now } = input;
  const orderId = 'orderId' in payload ? payload.orderId : null;
  await replacePending(db, env, businessId, { courierId, orderId }, now);
  const row: ProposalRow = {
    id: newId(),
    businessId,
    courierId,
    orderId,
    kind: payload.kind,
    status: 'pending',
    payloadJson: JSON.stringify(payload),
    baseJson: JSON.stringify(await routeBase(db, businessId, courierId)),
    summaryJson: JSON.stringify(input.summary),
    proposedBy: input.author.userId,
    proposedByName: input.author.name,
    createdAt: now,
    expiresAt: now + PROPOSAL_TTL_MS,
    respondedAt: null,
    respondedBy: null,
    declineReason: '',
    declineNote: '',
  };
  await db.insert(routeProposals).values(row);
  await announce(env, row);
  return row;
}

export async function findProposal(
  db: AppDb,
  businessId: string,
  id: string,
  courierId?: string,
): Promise<ProposalRow | undefined> {
  return db
    .select()
    .from(routeProposals)
    .where(
      and(
        eq(routeProposals.id, id),
        eq(routeProposals.businessId, businessId),
        ...(courierId ? [eq(routeProposals.courierId, courierId)] : []),
      ),
    )
    .get();
}

/** Moves a pending, unexpired proposal to its answer; only one caller can win. */
export async function settle(
  db: AppDb,
  id: string,
  answer: {
    status: Exclude<ProposalStatus, 'pending' | 'expired'>;
    by: string;
    reason?: string;
    note?: string;
  },
  now: number,
): Promise<ProposalRow | undefined> {
  return db
    .update(routeProposals)
    .set({
      status: answer.status,
      respondedAt: now,
      respondedBy: answer.by,
      declineReason: answer.reason ?? '',
      declineNote: answer.note ?? '',
    })
    .where(and(eq(routeProposals.id, id), eq(routeProposals.status, 'pending')))
    .returning()
    .get();
}

export async function markStale(db: AppDb, id: string): Promise<void> {
  await db.update(routeProposals).set({ status: 'stale' }).where(eq(routeProposals.id, id));
}

export function toProposalDto(row: ProposalRow, names: ReadonlyMap<string, string> = new Map()) {
  return {
    id: row.id,
    courierId: row.courierId,
    courierName: names.get(row.courierId) ?? '',
    orderId: row.orderId,
    kind: row.kind as ProposalPayload['kind'],
    status: row.status as ProposalStatus,
    summary: JSON.parse(row.summaryJson) as ChangeSummary,
    proposedByName: row.proposedByName,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    respondedAt: row.respondedAt,
    respondedBy: row.respondedBy,
    reason: row.declineReason,
    note: row.declineNote,
  };
}

export async function listProposals(
  db: AppDb,
  businessId: string,
  filter: { courierId?: string; orderId?: string } = {},
) {
  const rows = await db
    .select()
    .from(routeProposals)
    .where(
      and(
        eq(routeProposals.businessId, businessId),
        ...(filter.courierId ? [eq(routeProposals.courierId, filter.courierId)] : []),
        ...(filter.orderId ? [eq(routeProposals.orderId, filter.orderId)] : []),
      ),
    )
    .orderBy(desc(routeProposals.createdAt))
    .limit(50)
    .all();
  const fleet = await db
    .select({ id: couriers.id, name: couriers.name })
    .from(couriers)
    .where(eq(couriers.businessId, businessId))
    .all();
  const names = new Map(fleet.map((c) => [c.id, c.name]));
  return rows.map((row) => toProposalDto(row, names));
}

export async function pendingFor(db: AppDb, businessId: string, courierId: string) {
  const row = await db
    .select()
    .from(routeProposals)
    .where(
      and(
        eq(routeProposals.businessId, businessId),
        eq(routeProposals.courierId, courierId),
        eq(routeProposals.status, 'pending'),
      ),
    )
    .get();
  return row ? toProposalDto(row) : null;
}
