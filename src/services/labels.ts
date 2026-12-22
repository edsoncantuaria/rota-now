import { and, desc, eq, inArray } from 'drizzle-orm';
import { ACTIVE_STATUSES } from '../domain/orders';
import type { AppDb } from '../db/client';
import { orders, stores } from '../db/schema';
import { brandFor } from './branding';
import { buildLabel, toZpl, type LabelLang, type LabelSize } from './zpl';

export const MAX_BATCH = 100;

export interface LabelSelection {
  orderIds?: string[] | undefined;
  /** Manifest: every load the driver is carrying now. */
  courierId?: string | undefined;
}

export interface LabelOptions {
  size: LabelSize;
  lang: LabelLang;
  /** Overrides the saved preference for this print. */
  includeLogo?: boolean | undefined;
}

/** Labels of this business only, in the order asked for (manifest: oldest assignment first). */
export async function labelsFor(
  db: AppDb,
  businessId: string,
  selection: LabelSelection,
  { size, lang, includeLogo }: LabelOptions,
) {
  const ids = selection.orderIds?.slice(0, MAX_BATCH) ?? [];
  if (!selection.courierId && ids.length === 0) return [];
  const rows = await db
    .select({ order: orders, store: stores.name })
    .from(orders)
    .innerJoin(stores, eq(stores.id, orders.storeId))
    .where(
      and(
        eq(orders.businessId, businessId),
        selection.courierId
          ? and(eq(orders.courierId, selection.courierId), inArray(orders.status, ACTIVE_STATUSES))
          : inArray(orders.id, ids),
      ),
    )
    .orderBy(desc(orders.assignedAt))
    .limit(MAX_BATCH)
    .all();
  if (selection.courierId) rows.reverse();
  else rows.sort((a, b) => ids.indexOf(a.order.id) - ids.indexOf(b.order.id));
  const brand = await brandFor(db, businessId, size, includeLogo);
  return rows.map(({ order, store }) => {
    const label = buildLabel(
      {
        number: order.number,
        orderId: order.id,
        customer: order.customer,
        address: order.address,
        pickup: store,
        note: order.note,
        dueAt: order.dueAt,
      },
      size,
      lang,
      brand,
    );
    return { orderId: order.id, orderLabel: `R-${order.number}`, ...label, zpl: toZpl(label) };
  });
}
