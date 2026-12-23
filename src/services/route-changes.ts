/*
 * Every change the central makes to a driver's route goes through here. A route not yet in
 * execution changes at once; one in execution only receives a proposal.
 */
import { and, eq } from 'drizzle-orm';
import {
  MAX_ACTIVE_PER_COURIER,
  canDo,
  canTransition,
  type StoredStatus,
  type Vehicle,
} from '../domain/orders';
import type { AppDb } from '../db/client';
import { couriers, routePlanStops, routePlans, stores } from '../db/schema';
import type { Env } from '../env';
import {
  createProposal,
  findProposal,
  markStale,
  replacePending,
  routeMoved,
  settle,
  sweep,
  toProposalDto,
  announce,
  type Author,
  type ProposalPayload,
  type ProposalRow,
  type RouteBase,
} from './proposals';
import {
  applyAssign,
  applyPlan,
  applyRemoval,
  applyReorder,
  type PlanLoad,
  type Removal,
} from './route-apply';
import {
  driversOnRoute,
  isOpenStatus,
  latestPlan,
  openOrders,
  ordersOf,
  remainingStops,
  stopsOfOrder,
  type OrderRow,
  type PlanStopRow,
  type StopOrder,
} from './route-state';
import { summarize, type ChangeSummary } from './route-summary';
import { resolveAlert } from './alerts';
import { findOrder, activeCount } from './orders';

export interface ChangeContext {
  db: AppDb;
  env: Env;
  businessId: string;
  author: Author;
  now: number;
}

export type ChangeError =
  | 'not_found'
  | 'invalid_state'
  | 'conflict'
  | 'courier_unavailable'
  | 'courier_busy'
  | 'invalid_order';

export type ChangeOutcome =
  | { kind: 'applied'; skipped: number; held: number }
  | { kind: 'proposed'; proposal: ReturnType<typeof toProposalDto>; held: number }
  | { kind: 'error'; error: ChangeError };

const failed = (error: ChangeError): ChangeOutcome => ({ kind: 'error', error });
const applied = (skipped = 0, held = 0): ChangeOutcome => ({ kind: 'applied', skipped, held });

const courierRow = (ctx: ChangeContext, id: string) =>
  ctx.db
    .select()
    .from(couriers)
    .where(and(eq(couriers.id, id), eq(couriers.businessId, ctx.businessId)))
    .get();

async function withStores(ctx: ChangeContext, rows: readonly OrderRow[]): Promise<StopOrder[]> {
  const list = await ctx.db
    .select()
    .from(stores)
    .where(eq(stores.businessId, ctx.businessId))
    .all();
  const byId = new Map(list.map((s) => [s.id, s]));
  return rows.flatMap((order) => {
    const store = byId.get(order.storeId);
    return store ? [{ ...order, store }] : [];
  });
}

async function routeNow(ctx: ChangeContext, courierId: string) {
  const [current, open, courier] = await Promise.all([
    latestPlan(ctx.db, ctx.businessId, courierId),
    openOrders(ctx.db, ctx.businessId, courierId),
    courierRow(ctx, courierId),
  ]);
  const listed = await withStores(ctx, open);
  const stops = current?.stops ?? [];
  const from =
    courier && courier.lastLat !== null && courier.lastLng !== null
      ? { lat: courier.lastLat, lng: courier.lastLng }
      : null;
  return {
    open: listed,
    planStops: stops,
    before: remainingStops(stops, listed),
    from,
    vehicle: (courier?.vehicle ?? 'moto') as Vehicle,
  };
}

async function propose(
  ctx: ChangeContext,
  courierId: string,
  payload: ProposalPayload,
  summary: ChangeSummary,
  held = 0,
): Promise<ChangeOutcome> {
  const row = await createProposal(ctx.db, ctx.env, {
    businessId: ctx.businessId,
    courierId,
    payload,
    summary,
    author: ctx.author,
    now: ctx.now,
  });
  const courier = await courierRow(ctx, courierId);
  return {
    kind: 'proposed',
    proposal: toProposalDto(row, new Map([[courierId, courier?.name ?? '']])),
    held,
  };
}

/** Same rules as the direct assignment, checked before asking anyone. */
async function canTake(ctx: ChangeContext, courierId: string): Promise<ChangeError | null> {
  const courier = await courierRow(ctx, courierId);
  if (!courier || courier.state !== 'active' || !courier.sharing) return 'courier_unavailable';
  return (await activeCount(ctx.db, courierId)) >= MAX_ACTIVE_PER_COURIER ? 'courier_busy' : null;
}

async function proposeAdd(
  ctx: ChangeContext,
  courierId: string,
  order: OrderRow,
  expectedCourierId: string | null,
  released: boolean,
  alertId?: string,
): Promise<ChangeOutcome> {
  const route = await routeNow(ctx, courierId);
  const [mine] = await withStores(ctx, [order]);
  const after = mine ? [...route.before, ...stopsOfOrder(mine)] : route.before;
  const summary = await summarize(ctx.env, {
    ...route,
    after,
    orderLabel: `R-${order.number}`,
  });
  return propose(
    ctx,
    courierId,
    {
      kind: 'add_order',
      orderId: order.id,
      expectedCourierId,
      ...(released ? { released: true } : {}),
      ...(alertId ? { alertId } : {}),
    },
    summary,
  );
}

async function proposeRemoval(
  ctx: ChangeContext,
  courierId: string,
  order: OrderRow,
  change: { removal?: Removal; toCourierId?: string; alertId?: string },
): Promise<ChangeOutcome> {
  const route = await routeNow(ctx, courierId);
  const summary = await summarize(ctx.env, {
    ...route,
    after: route.before.filter((s) => s.orderId !== order.id),
    orderLabel: `R-${order.number}`,
    outcome: change.toCourierId ? 'reassign' : change.removal!.to,
  });
  return propose(ctx, courierId, { kind: 'remove_order', orderId: order.id, ...change }, summary);
}

export async function requestAssign(
  ctx: ChangeContext,
  orderId: string,
  input: { courierId: string; expectedCourierId: string | null },
  alertId?: string,
): Promise<ChangeOutcome> {
  const order = await findOrder(ctx.db, ctx.businessId, orderId);
  if (!order) return failed('not_found');
  if (!canDo('assign', order.status as StoredStatus)) return failed('invalid_state');
  if ((order.courierId ?? null) !== input.expectedCourierId) return failed('conflict');
  const onRoute = await driversOnRoute(ctx.db, ctx.businessId, ctx.now);
  const moving = order.courierId !== input.courierId;
  const source = moving ? order.courierId : null;
  if (moving && (onRoute.has(input.courierId) || (source && onRoute.has(source)))) {
    const problem = await canTake(ctx, input.courierId);
    if (problem) return failed(problem);
    // The driver losing the load answers first; the one receiving it answers next.
    if (source && onRoute.has(source))
      return proposeRemoval(ctx, source, order, { toCourierId: input.courierId, alertId });
    return proposeAdd(ctx, input.courierId, order, order.courierId, false, alertId);
  }
  const result = await applyAssign(
    ctx.db,
    ctx.env,
    ctx.businessId,
    orderId,
    input.courierId,
    input.expectedCourierId,
    ctx.now,
  );
  if (result !== 'ok') return failed(result);
  await replacePending(ctx.db, ctx.env, ctx.businessId, { orderId }, ctx.now);
  return applied();
}

export async function requestRemoval(
  ctx: ChangeContext,
  orderId: string,
  removal: Removal,
  expectedVersion?: number,
): Promise<ChangeOutcome> {
  const order = await findOrder(ctx.db, ctx.businessId, orderId);
  if (!order) return failed('not_found');
  const status = order.status as StoredStatus;
  if (expectedVersion !== undefined && expectedVersion !== order.version) return failed('conflict');
  if (!canTransition(status, removal.to)) return failed('invalid_state');
  if (order.courierId && isOpenStatus(status)) {
    const onRoute = await driversOnRoute(ctx.db, ctx.businessId, ctx.now);
    if (onRoute.has(order.courierId))
      return proposeRemoval(ctx, order.courierId, order, { removal });
  }
  const result = await applyRemoval(
    ctx.db,
    ctx.env,
    ctx.businessId,
    orderId,
    removal,
    ctx.now,
    expectedVersion,
  );
  if (result !== 'ok') return failed(result);
  await replacePending(ctx.db, ctx.env, ctx.businessId, { orderId }, ctx.now);
  return applied();
}

export async function requestPlan(
  ctx: ChangeContext,
  planId: string,
  courierId: string,
): Promise<ChangeOutcome> {
  const plan = await ctx.db
    .select()
    .from(routePlans)
    .where(and(eq(routePlans.id, planId), eq(routePlans.businessId, ctx.businessId)))
    .get();
  if (!plan) return failed('not_found');
  const courier = await courierRow(ctx, courierId);
  if (!courier || courier.state !== 'active') return failed('courier_unavailable');
  const planStops = (
    await ctx.db.select().from(routePlanStops).where(eq(routePlanStops.planId, planId)).all()
  ).sort((a, b) => a.seq - b.seq);
  const byId = await ordersOf(
    ctx.db,
    ctx.businessId,
    planStops.flatMap((s) => (s.orderId ? [s.orderId] : [])),
  );
  const onRoute = await driversOnRoute(ctx.db, ctx.businessId, ctx.now);
  const loads: PlanLoad[] = [];
  const incoming: OrderRow[] = [];
  let held = 0;
  for (const order of byId.values()) {
    const status = order.status as StoredStatus;
    if (!canDo('assign', status) || order.courierId === courierId) continue;
    // A load another driver is carrying only moves with that driver's consent, asked per load.
    if (order.courierId && onRoute.has(order.courierId)) {
      held += 1;
      continue;
    }
    loads.push({ orderId: order.id, expectedCourierId: order.courierId });
    incoming.push(order);
  }
  if (onRoute.has(courierId)) {
    const route = await routeNow(ctx, courierId);
    const listed = [...route.open, ...(await withStores(ctx, incoming))];
    const summary = await summarize(ctx.env, {
      ...route,
      after: remainingStops(planStops, listed),
    });
    return propose(ctx, courierId, { kind: 'plan', planId, loads }, summary, held);
  }
  const sent = await applyPlan(ctx.db, ctx.env, ctx.businessId, planId, courierId, loads, ctx.now);
  if (sent.result !== 'ok') return failed(sent.result);
  await replacePending(ctx.db, ctx.env, ctx.businessId, { courierId }, ctx.now);
  return applied(sent.skipped, held);
}

export async function requestReorder(
  ctx: ChangeContext,
  planId: string,
  stopIds: string[],
): Promise<ChangeOutcome> {
  const plan = await ctx.db
    .select()
    .from(routePlans)
    .where(and(eq(routePlans.id, planId), eq(routePlans.businessId, ctx.businessId)))
    .get();
  if (!plan) return failed('not_found');
  const courierId = plan.assignedCourierId;
  const onRoute = courierId ? await driversOnRoute(ctx.db, ctx.businessId, ctx.now) : null;
  if (courierId && onRoute?.has(courierId)) {
    const route = await routeNow(ctx, courierId);
    const current = await latestPlan(ctx.db, ctx.businessId, courierId);
    // An older plan is no longer what the driver follows: reordering it changes nothing for them.
    if (current?.plan.id === planId) {
      const movable = route.planStops.filter((s) => s.type !== 'start' && s.type !== 'end');
      const byId = new Map(movable.map((s) => [s.id, s]));
      if (
        stopIds.length !== movable.length ||
        new Set(stopIds).size !== stopIds.length ||
        stopIds.some((id) => !byId.has(id))
      )
        return failed('invalid_order');
      const reordered: PlanStopRow[] = stopIds.map((id) => byId.get(id)!);
      const summary = await summarize(ctx.env, {
        ...route,
        after: remainingStops(reordered, route.open),
      });
      return propose(ctx, courierId, { kind: 'reorder', planId, stopIds }, summary);
    }
  }
  const result = await applyReorder(ctx.db, ctx.env, ctx.businessId, planId, stopIds, ctx.now);
  return result === 'ok' ? applied() : failed(result);
}

async function closeAlert(ctx: ChangeContext, alertId: string | undefined): Promise<void> {
  if (alertId) await resolveAlert(ctx.db, ctx.env, ctx.businessId, alertId, ctx.now);
}

/** Writes what the driver agreed to; false when the route or the load moved on. */
async function carryOut(
  ctx: ChangeContext,
  row: ProposalRow,
  payload: ProposalPayload,
): Promise<boolean> {
  const { db, env, businessId, now } = ctx;
  if (await routeMoved(db, businessId, row.courierId, JSON.parse(row.baseJson) as RouteBase))
    return false;
  if (payload.kind === 'add_order') {
    if (!payload.released && payload.expectedCourierId) {
      const onRoute = await driversOnRoute(db, businessId, now);
      if (onRoute.has(payload.expectedCourierId)) return false;
    }
    const result = await applyAssign(
      db,
      env,
      businessId,
      payload.orderId,
      row.courierId,
      payload.expectedCourierId,
      now,
    );
    if (result === 'ok') await closeAlert(ctx, payload.alertId);
    return result === 'ok';
  }
  if (payload.kind === 'remove_order') {
    const order = await findOrder(db, businessId, payload.orderId);
    if (!order || order.courierId !== row.courierId || !isOpenStatus(order.status)) return false;
    if (!payload.toCourierId)
      return (await applyRemoval(db, env, businessId, order.id, payload.removal!, now)) === 'ok';
    if (await canTake(ctx, payload.toCourierId)) return false;
    const onRoute = await driversOnRoute(db, businessId, now);
    if (onRoute.has(payload.toCourierId)) {
      const asked = await proposeAdd(
        ctx,
        payload.toCourierId,
        order,
        row.courierId,
        true,
        payload.alertId,
      );
      return asked.kind === 'proposed';
    }
    const result = await applyAssign(
      db,
      env,
      businessId,
      order.id,
      payload.toCourierId,
      row.courierId,
      now,
    );
    if (result === 'ok') await closeAlert(ctx, payload.alertId);
    return result === 'ok';
  }
  if (payload.kind === 'plan') {
    const sent = await applyPlan(
      db,
      env,
      businessId,
      payload.planId,
      row.courierId,
      payload.loads,
      now,
    );
    if (sent.result !== 'ok') return false;
    // The driver has just agreed to it: no second "new route" confirmation.
    await db
      .update(routePlans)
      .set({ status: 'acknowledged', acknowledgedAt: now, updatedAt: now })
      .where(eq(routePlans.id, payload.planId));
    return true;
  }
  return (await applyReorder(db, env, businessId, payload.planId, payload.stopIds, now)) === 'ok';
}

export type AnswerResult = 'ok' | 'not_found' | 'proposal_closed' | 'proposal_stale';

/** The driver's answer. Repeating the same answer is harmless and applies nothing twice. */
export async function answerProposal(
  db: AppDb,
  env: Env,
  auth: { businessId: string; courierId: string },
  id: string,
  answer: { accept: true } | { accept: false; reason: string; note: string },
  now: number,
): Promise<AnswerResult> {
  await sweep(db, env, auth.businessId, now);
  const found = await findProposal(db, auth.businessId, id, auth.courierId);
  if (!found) return 'not_found';
  const wanted = answer.accept ? 'accepted' : 'declined';
  if (found.status !== 'pending') {
    if (found.status === wanted) return 'ok';
    return found.status === 'stale' ? 'proposal_stale' : 'proposal_closed';
  }
  const row = await settle(
    db,
    id,
    answer.accept
      ? { status: 'accepted', by: 'driver' }
      : { status: 'declined', by: 'driver', reason: answer.reason, note: answer.note },
    now,
  );
  if (!row) return 'proposal_closed';
  if (answer.accept) {
    const ctx: ChangeContext = {
      db,
      env,
      businessId: auth.businessId,
      author: { userId: row.proposedBy, name: row.proposedByName },
      now,
    };
    if (!(await carryOut(ctx, row, JSON.parse(row.payloadJson) as ProposalPayload))) {
      await markStale(db, id);
      await announce(env, { ...row, status: 'stale' });
      return 'proposal_stale';
    }
  }
  await announce(env, row);
  return 'ok';
}
