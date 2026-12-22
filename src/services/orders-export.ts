import { asc, eq } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { orders } from '../db/schema';

const csvCell = (value: string | number): string => {
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export async function exportOrders(db: AppDb, businessId: string) {
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.businessId, businessId))
    .orderBy(asc(orders.number))
    .all();
  return rows.map((order) => ({
    number: order.number,
    customer: order.customer,
    customerPhone: order.customerPhone,
    address: order.address,
    region: order.region,
    note: order.note,
    storeId: order.storeId,
    destLat: order.destLat,
    destLng: order.destLng,
    status: order.status,
    courierId: order.courierId,
    dueAt: order.dueAt,
    createdAt: order.createdAt,
    deliveredAt: order.deliveredAt,
    receivedBy: order.receivedBy,
    distanceM: order.distanceM,
    publicToken: order.publicToken,
  }));
}

export function ordersCsv(rows: Awaited<ReturnType<typeof exportOrders>>): string {
  const header = [
    'number',
    'customer',
    'customer_phone',
    'address',
    'region',
    'note',
    'store_id',
    'dest_lat',
    'dest_lng',
    'status',
    'courier_id',
    'due_at',
    'created_at',
    'delivered_at',
    'received_by',
  ];
  const lines = rows.map((order) =>
    [
      order.number,
      order.customer,
      order.customerPhone,
      order.address,
      order.region,
      order.note,
      order.storeId,
      order.destLat,
      order.destLng,
      order.status,
      order.courierId ?? '',
      order.dueAt,
      order.createdAt,
      order.deliveredAt ?? '',
      order.receivedBy,
    ]
      .map(csvCell)
      .join(','),
  );
  return [header.join(','), ...lines].join('\n') + '\n';
}
