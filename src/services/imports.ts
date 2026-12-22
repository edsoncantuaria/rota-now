import { asc, eq, and, ne } from 'drizzle-orm';
import { orderInput } from '../domain/validation';
import type { AppDb } from '../db/client';
import { orders, stores } from '../db/schema';
import { createOrder } from './orders';

export interface ImportError {
  row: number;
  field?: string;
  error: string;
}

export interface ImportReport {
  total: number;
  imported: number;
  errors: ImportError[];
  dryRun: boolean;
}

const csvCell = (value: string | number): string => {
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** RFC-4180 style parser: quoted cells, escaped quotes and line endings. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') {
      quoted = true;
      continue;
    }
    if (ch === ',') {
      row.push(cell);
      cell = '';
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      cell = '';
      if (row.some((value) => value.trim() !== '')) rows.push(row);
      row = [];
      continue;
    }
    cell += ch;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    if (row.some((value) => value.trim() !== '')) rows.push(row);
  }
  return rows;
}

const canonicalKey = (key: string): string =>
  key
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

interface ImportRow {
  customer?: unknown;
  customerPhone?: unknown;
  address?: unknown;
  region?: unknown;
  storeId?: unknown;
  store?: unknown;
  note?: unknown;
  destLat?: unknown;
  destLng?: unknown;
  dueAt?: unknown;
}

function mapRow(record: Record<string, unknown>): ImportRow {
  const mapped: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) mapped[canonicalKey(key)] = value;
  const num = (value: unknown): unknown => {
    if (value === undefined || value === null || value === '') return undefined;
    if (typeof value === 'number') return value;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : value;
  };
  return {
    customer: mapped['customer'],
    customerPhone: mapped['customerphone'] ?? mapped['phone'],
    address: mapped['address'],
    region: mapped['region'],
    storeId: mapped['storeid'],
    store: mapped['store'] ?? mapped['storename'],
    note: mapped['note'] ?? '',
    destLat: num(mapped['destlat'] ?? mapped['lat']),
    destLng: num(mapped['destlng'] ?? mapped['lng']),
    dueAt: num(mapped['dueat']),
  };
}

export async function importOrders(
  db: AppDb,
  businessId: string,
  format: 'json' | 'csv',
  data: string | Record<string, unknown>[],
  dryRun: boolean,
  now: number,
): Promise<ImportReport> {
  let records: { row: number; record: Record<string, unknown> }[] = [];
  const errors: ImportError[] = [];
  if (format === 'json') {
    let parsed: unknown = data;
    if (typeof data === 'string') {
      try {
        parsed = JSON.parse(data) as unknown;
      } catch {
        return { total: 0, imported: 0, errors: [{ row: 0, error: 'invalid_json' }], dryRun };
      }
    }
    const list = Array.isArray(parsed)
      ? parsed
      : parsed &&
          typeof parsed === 'object' &&
          Array.isArray((parsed as { orders?: unknown }).orders)
        ? (parsed as { orders: unknown[] }).orders
        : null;
    if (!list)
      return { total: 0, imported: 0, errors: [{ row: 0, error: 'invalid_json' }], dryRun };
    records = list.map((record, index) => ({
      row: index + 1,
      record: (record && typeof record === 'object' ? record : {}) as Record<string, unknown>,
    }));
  } else if (typeof data === 'string') {
    const table = parseCsv(data);
    const header = table[0];
    if (!header)
      return { total: 0, imported: 0, errors: [{ row: 1, error: 'missing_header' }], dryRun };
    const keys = header.map((value) => value.trim());
    records = table.slice(1).map((cells, index) => {
      const record: Record<string, unknown> = {};
      keys.forEach((key, column) => {
        record[key] = cells[column] ?? '';
      });
      return { row: index + 2, record };
    });
  } else {
    return { total: 0, imported: 0, errors: [{ row: 0, error: 'invalid_csv' }], dryRun };
  }

  const storeRows = await db
    .select({ id: stores.id, name: stores.name })
    .from(stores)
    .where(and(eq(stores.businessId, businessId), ne(stores.kind, 'adhoc')))
    .all();
  const storeByName = new Map(storeRows.map((s) => [canonicalKey(s.name), s.id]));
  const storeIds = new Set(storeRows.map((s) => s.id));
  let imported = 0;
  for (const { row, record } of records) {
    const mapped = mapRow(record);
    const storeIdRaw =
      typeof mapped.storeId === 'string' && mapped.storeId.trim() !== ''
        ? mapped.storeId.trim()
        : typeof mapped.store === 'string'
          ? storeByName.get(canonicalKey(mapped.store))
          : undefined;
    const parsed = orderInput.safeParse({
      customer: mapped.customer,
      customerPhone: mapped.customerPhone,
      address: mapped.address,
      region: mapped.region,
      storeId: storeIdRaw,
      note: typeof mapped.note === 'string' ? mapped.note : '',
      ...(mapped.destLat !== undefined ? { destLat: mapped.destLat } : {}),
      ...(mapped.destLng !== undefined ? { destLng: mapped.destLng } : {}),
      ...(mapped.dueAt !== undefined ? { dueAt: mapped.dueAt } : {}),
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        errors.push({
          row,
          field: issue.path.join('.') || undefined,
          error: issue.message,
        });
      }
      continue;
    }
    // Imported rows always name a registered place.
    if (!parsed.data.storeId || !storeIds.has(parsed.data.storeId)) {
      errors.push({ row, field: 'storeId', error: 'store_not_found' });
      continue;
    }
    if (dryRun) {
      imported += 1;
      continue;
    }
    const created = await createOrder(db, businessId, parsed.data, now);
    if ('error' in created) {
      errors.push({ row, field: 'storeId', error: created.error });
      continue;
    }
    imported += 1;
  }
  return { total: records.length, imported, errors, dryRun };
}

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
