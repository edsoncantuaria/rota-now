/** What a driver did and what the company did, read from the order timeline. */
import { and, count, desc, eq, gte, inArray, lt, lte, or } from 'drizzle-orm';
import type { z } from 'zod';
import type { AppDb } from '../db/client';
import { businesses, orderEvents, orders, stores } from '../db/schema';
import type { courierHistoryQuery } from '../domain/validation';

type Query = z.infer<typeof courierHistoryQuery>;

const TYPES = { pickup: 'picked_up', delivered: 'delivered', failed: 'failed' } as const;
const ALL_TYPES = Object.values(TYPES);

export interface HistoryTotals {
  pickups: number;
  delivered: number;
  failed: number;
}

async function totals(db: AppDb, scope: ReturnType<typeof and>): Promise<HistoryTotals> {
  const rows = await db
    .select({ type: orderEvents.type, n: count() })
    .from(orderEvents)
    .innerJoin(orders, eq(orders.id, orderEvents.orderId))
    .where(scope)
    .groupBy(orderEvents.type)
    .all();
  const of = (type: string): number => rows.find((row) => row.type === type)?.n ?? 0;
  return { pickups: of(TYPES.pickup), delivered: of(TYPES.delivered), failed: of(TYPES.failed) };
}

export async function courierHistoryFor(
  db: AppDb,
  who: { businessId: string; courierId: string },
  query: Query,
  now: number,
) {
  const inPeriod = and(
    eq(orders.businessId, who.businessId),
    gte(orderEvents.at, query.from),
    lte(orderEvents.at, query.to ?? now),
  );
  const own = and(inPeriod, eq(orderEvents.courierId, who.courierId));
  const [cursorAt, cursorId] = query.cursor?.split(':') ?? [];
  const before = Number(cursorAt);
  const rows = await db
    .select({
      id: orderEvents.id,
      type: orderEvents.type,
      at: orderEvents.at,
      orderId: orders.id,
      number: orders.number,
      customer: orders.customer,
      address: orders.address,
      failureReason: orders.failureReason,
      storeName: stores.name,
      storeAddress: stores.address,
    })
    .from(orderEvents)
    .innerJoin(orders, eq(orders.id, orderEvents.orderId))
    .innerJoin(stores, eq(stores.id, orders.storeId))
    .where(
      and(
        own,
        inArray(orderEvents.type, query.status === 'all' ? ALL_TYPES : [TYPES[query.status]]),
        cursorId
          ? or(
              lt(orderEvents.at, before),
              and(eq(orderEvents.at, before), lt(orderEvents.id, cursorId)),
            )
          : undefined,
      ),
    )
    .orderBy(desc(orderEvents.at), desc(orderEvents.id))
    .limit(query.limit + 1)
    .all();
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  const offSite = page.length
    ? await db
        .select({ orderId: orderEvents.orderId })
        .from(orderEvents)
        .where(
          and(
            eq(orderEvents.type, 'pickup_offsite'),
            eq(orderEvents.courierId, who.courierId),
            inArray(
              orderEvents.orderId,
              page.map((row) => row.orderId),
            ),
          ),
        )
        .all()
    : [];
  const away = new Set(offSite.map((row) => row.orderId));
  const business = await db
    .select({ name: businesses.name })
    .from(businesses)
    .where(eq(businesses.id, who.businessId))
    .get();
  return {
    business: business?.name ?? '',
    items: page.map((row) => {
      const pickup = row.type === TYPES.pickup;
      return {
        id: row.id,
        type: pickup ? 'pickup' : row.type,
        at: row.at,
        orderId: row.orderId,
        label: `RN-${String(row.number).padStart(4, '0')}`,
        place: pickup ? row.storeName : row.customer,
        address: pickup ? row.storeAddress : row.address,
        offSite: pickup && away.has(row.orderId),
        reason: row.type === TYPES.failed ? row.failureReason : '',
      };
    }),
    nextCursor: rows.length > query.limit && last ? `${last.at}:${last.id}` : null,
    totals: await totals(db, and(own, inArray(orderEvents.type, ALL_TYPES))),
    company: await totals(db, and(inPeriod, inArray(orderEvents.type, ALL_TYPES))),
  };
}
