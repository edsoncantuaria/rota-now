import { eq } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { businesses, orders, stores } from '../db/schema';
import { partsOf } from '../domain/address-fields';
import { CODE_ATTEMPTS } from '../domain/orders';
import { courierHome } from './courier-flow';
import { label, loadContext, routeOf, toCourierDto } from './order-dto';
import { labelCode } from './zpl';

type OrderRow = typeof orders.$inferSelect;
type StoreRow = typeof stores.$inferSelect;

/** What the courier needs to do one delivery, and nothing else about the order. */
function toCourierOrder(order: OrderRow, store: StoreRow) {
  return {
    id: order.id,
    label: label(order.number),
    /** What the label barcode / QR of this load carries (docs/labels.md). */
    labelCode: labelCode(order),
    status: order.status,
    customer: order.customer,
    customerPhone: order.customerPhone,
    address: order.address,
    ...partsOf(order),
    note: order.note,
    weightKg: order.weightKg,
    volumeM3: order.volumeM3,
    store: { name: store.name, lat: store.lat, lng: store.lng },
    dest: { lat: order.destLat, lng: order.destLng },
    route: routeOf(order, store),
    dueAt: order.dueAt,
    pickedUpAt: order.pickedUpAt,
    attemptsLeft: Math.max(0, CODE_ATTEMPTS - order.codeAttempts),
  };
}

/** The courier app's home screen: who they work for, active orders and today's figures. */
export async function courierView(db: AppDb, courierId: string, businessId: string, now: number) {
  const home = await courierHome(db, courierId, now);
  if (!home) return null;
  const ctx = await loadContext(db, businessId);
  const business = await db
    .select({ name: businesses.name })
    .from(businesses)
    .where(eq(businesses.id, businessId))
    .get();
  return {
    business: business?.name ?? '',
    courier: toCourierDto(home.courier),
    orders: home.active.flatMap((order) => {
      const store = ctx.stores.get(order.storeId);
      return store ? [toCourierOrder(order, store)] : [];
    }),
    stats: home.stats,
  };
}
