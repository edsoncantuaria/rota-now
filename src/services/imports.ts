import { MAX_VOLUME_M3, MAX_WEIGHT_KG } from '../domain/capacity';
import { eq, and, ne } from 'drizzle-orm';
import type { ZodIssue } from 'zod';
import { parseAddress } from '../domain/address';
import {
  ADDRESS_KEYS,
  ADDRESS_MAX,
  cepDigits,
  composeAddress,
  filledParts,
  maskCep,
  partsOf,
  searchQuery,
  ufOf,
  type AddressKey,
  type AddressParts,
} from '../domain/address-fields';
import { REGIONS, REGION_IDS, type RegionId } from '../domain/city';
import { parseCsv } from '../domain/csv';
import { haversineM, type LatLng } from '../domain/geo';
import {
  canonicalKey,
  columnOf,
  parseDeadline,
  parseDecimal,
  regionOf,
  type ImportColumn,
} from '../domain/import-columns';
import { orderInput } from '../domain/validation';
import type { AppDb } from '../db/client';
import { stores } from '../db/schema';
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

/** Coordinates for an address of a row that carries none; null when nothing was found. */
export type AddressLookup = (address: string) => Promise<LatLng | null>;

/** Street, district and city of a postal code; null when it is unknown. */
export type CepLookup = (cep: string) => Promise<Partial<AddressParts> | null>;

/** Address searches one import may spend (the public geocoder allows one per second). */
const LOOKUP_LIMIT = 25;

const measureOf = (value: string | undefined, max: number): number | undefined => {
  const parsed = value ? parseDecimal(value) : null;
  return parsed !== null && parsed > 0 && parsed <= max ? parsed : undefined;
};

interface Cells {
  values: Partial<Record<ImportColumn, string>>;
  /** Priority has no field of its own: it travels in the note. */
  extras: string[];
}

function readCells(record: Record<string, unknown>): Cells {
  const values: Cells['values'] = {};
  const extras: string[] = [];
  for (const [header, raw] of Object.entries(record)) {
    const column = columnOf(header);
    const value = raw === undefined || raw === null ? '' : String(raw).trim();
    if (!column || !value || values[column] !== undefined) continue;
    values[column] = value;
    // A weight or volume that is not a usable number is kept as written, in the note.
    const unread =
      (column === 'weight' && measureOf(value, MAX_WEIGHT_KG) === undefined) ||
      (column === 'volume' && measureOf(value, MAX_VOLUME_M3) === undefined);
    if (unread || column === 'priority') extras.push(`${header.trim()}: ${value}`);
  }
  return { values, extras };
}

interface Place {
  id: string;
  name: string;
  address: string;
}

type Pickup = { storeId: string } | { address: string } | null;

/** A registered place by id, name or address; else the only one, or a one-off address. */
function pickupOf({ values }: Cells, places: Place[]): Pickup {
  if (values.storeId) return { storeId: values.storeId };
  const text = values.pickup;
  if (!text) return places.length === 1 ? { storeId: places[0]!.id } : null;
  const key = canonicalKey(text);
  const found = places.find((p) => canonicalKey(p.name) === key || canonicalKey(p.address) === key);
  if (found) return { storeId: found.id };
  return text.length >= 6 && /[\d,]/.test(text) ? { address: text } : null;
}

const nearestRegion = (point: LatLng): RegionId =>
  [...REGION_IDS].sort((a, b) => haversineM(point, REGIONS[a]) - haversineM(point, REGIONS[b]))[0]!;

const OWN_CODES = /^[a-z_]+$/;

function codeOf(issue: ZodIssue, value: unknown): string {
  if (OWN_CODES.test(issue.message)) return issue.message;
  if (value === undefined || value === '') return 'missing';
  if (issue.code === 'too_small') return 'too_short';
  return issue.code === 'too_big' ? 'too_long' : 'invalid_value';
}

interface RowContext {
  row: number;
  places: Place[];
  lookup: AddressLookup | null;
  cepLookup: CepLookup | null;
  dryRun: boolean;
}

/** The address pieces of a row and, when they describe the street, what to search for. */
async function addressOf(
  { values }: Cells,
  ctx: RowContext,
): Promise<{ parts: AddressParts; address: string; query: string }> {
  const written = values.address ?? '';
  const parts = partsOf(values);
  parts.cep = cepDigits(parts.cep).length === 8 ? cepDigits(parts.cep) : '';
  parts.uf = ufOf(parts.uf);
  const clip = (key: AddressKey) => (parts[key] = parts[key].slice(0, ADDRESS_MAX[key]));
  ADDRESS_KEYS.forEach(clip);
  // The address column is only the street when number or postal code come on their own.
  if ((parts.houseNumber || parts.cep) && !parseAddress(written).number)
    parts.street = written.slice(0, ADDRESS_MAX.street);
  if (!written && parts.cep) {
    const found = await ctx.cepLookup?.(parts.cep);
    if (found) {
      parts.street = found.street ?? '';
      parts.district ||= found.district ?? '';
      parts.city ||= found.city ?? '';
      parts.uf ||= found.uf ?? '';
    }
  }
  if (parts.street) return { parts, address: composeAddress(parts), query: searchQuery(parts) };
  // A dry run spends no lookup, so the postal code stands for the address.
  const pending = ctx.dryRun && !written && parts.cep ? `CEP ${maskCep(parts.cep)}` : written;
  return { parts, address: pending, query: written };
}

type Parsed = { data: ReturnType<typeof orderInput.parse> } | { errors: ImportError[] };

async function parseRow(cells: Cells, ctx: RowContext): Promise<Parsed> {
  const { values } = cells;
  const errors: ImportError[] = [];
  const fail = (field: string, error: string) => errors.push({ row: ctx.row, field, error });
  const coordinate = (column: 'lat' | 'lng'): number | undefined => {
    const text = values[column];
    if (!text) return undefined;
    const value = parseDecimal(text);
    if (value === null) fail(column, 'invalid_number');
    return value ?? undefined;
  };
  let lat = coordinate('lat');
  let lng = coordinate('lng');

  let dueAt = values.dueAt ? Number(values.dueAt) : undefined;
  if (dueAt !== undefined && !Number.isFinite(dueAt)) fail('deadline', 'invalid_date');
  if (values.deadline) {
    const parsed = parseDeadline(values.deadline);
    if (parsed === null) fail('deadline', 'invalid_date');
    else dueAt = parsed;
  }

  let region: string | undefined = values.region;
  if (region) region = regionOf(region) ?? region;
  const named = !!region;
  region ??= regionOf(values.district ?? '') ?? undefined;
  const { parts, address, query } = await addressOf(cells, ctx);

  const pickup = pickupOf(cells, ctx.places);
  if (!pickup) fail('store', 'store_not_found');

  // Without coordinates or a region the address has to be found, never guessed. A row with
  // its street apart is also searched when only the neighbourhood named the region.
  const search = !region || (!named && !!parts.street);
  if (lat === undefined && lng === undefined && search && query && ctx.lookup) {
    const found = await ctx.lookup(query);
    if (found) ({ lat, lng } = found);
    else if (!region) fail('address', 'place_not_found');
  }
  if (!region)
    region = lat !== undefined && lng !== undefined ? nearestRegion({ lat, lng }) : 'centro';

  let oneOff: { address: string; lat: number; lng: number } | undefined;
  if (pickup && 'address' in pickup) {
    const found = ctx.lookup ? await ctx.lookup(pickup.address) : { lat: 0, lng: 0 };
    if (found) oneOff = { address: pickup.address.slice(0, 160), ...found };
    else fail('store', 'place_not_found');
  }

  const candidate = {
    customer: values.customer ?? '',
    customerPhone: values.customerPhone ?? '',
    ...filledParts(parts),
    address,
    region,
    ...(pickup && 'storeId' in pickup ? { storeId: pickup.storeId } : {}),
    ...(oneOff ? { pickup: oneOff } : {}),
    note: [values.note, ...cells.extras].filter(Boolean).join(' · ').slice(0, 140),
    ...(lat !== undefined ? { destLat: lat } : {}),
    ...(lng !== undefined ? { destLng: lng } : {}),
    ...(dueAt !== undefined && Number.isFinite(dueAt) ? { dueAt } : {}),
    weightKg: measureOf(values.weight, MAX_WEIGHT_KG),
    volumeM3: measureOf(values.volume, MAX_VOLUME_M3),
  };
  const parsed = orderInput.safeParse(candidate);
  if (!parsed.success)
    for (const issue of parsed.error.issues) {
      const field = issue.path.join('.');
      if (field === 'storeId' && !pickup) continue;
      fail(field || 'row', codeOf(issue, (candidate as Record<string, unknown>)[field]));
    }
  return errors.length || !parsed.success ? { errors } : { data: parsed.data };
}

type Records = { row: number; record: Record<string, unknown> }[];

function readRecords(
  format: 'json' | 'csv',
  data: string | Record<string, unknown>[],
): { records: Records } | { failure: ImportError } {
  if (format === 'csv') {
    if (typeof data !== 'string') return { failure: { row: 0, error: 'invalid_csv' } };
    const [header, ...lines] = parseCsv(data);
    if (!header) return { failure: { row: 1, error: 'missing_header' } };
    return {
      records: lines.map((cells, index) => ({
        row: index + 2,
        record: Object.fromEntries(header.map((key, column) => [key, cells[column] ?? ''])),
      })),
    };
  }
  let parsed: unknown = data;
  if (typeof data === 'string') {
    try {
      parsed = JSON.parse(data.replace(/^\uFEFF/, '')) as unknown;
    } catch {
      return { failure: { row: 0, error: 'invalid_json' } };
    }
  }
  const wrapped = (parsed as { orders?: unknown } | null)?.orders;
  const list = Array.isArray(parsed) ? parsed : Array.isArray(wrapped) ? wrapped : null;
  if (!list) return { failure: { row: 0, error: 'invalid_json' } };
  return {
    records: list.map((record, index) => ({
      row: index + 1,
      record: (record && typeof record === 'object' ? record : {}) as Record<string, unknown>,
    })),
  };
}

/** Bounds the lookups of one import. */
function limited<T>(lookup: (value: string) => Promise<T | null>) {
  let spent = 0;
  return async (value: string): Promise<T | null> =>
    spent++ < LOOKUP_LIMIT ? lookup(value) : null;
}

export async function importOrders(
  db: AppDb,
  businessId: string,
  format: 'json' | 'csv',
  data: string | Record<string, unknown>[],
  dryRun: boolean,
  now: number,
  lookup: AddressLookup = async () => null,
  cepLookup: CepLookup = async () => null,
): Promise<ImportReport> {
  const read = readRecords(format, data);
  if ('failure' in read) return { total: 0, imported: 0, errors: [read.failure], dryRun };
  const places = await db
    .select({ id: stores.id, name: stores.name, address: stores.address })
    .from(stores)
    .where(and(eq(stores.businessId, businessId), ne(stores.kind, 'adhoc')))
    .all();
  const placeIds = new Set(places.map((p) => p.id));
  // A dry run checks the file without spending address searches.
  const search = dryRun ? null : limited(lookup);
  const postal = dryRun ? null : limited(cepLookup);
  const errors: ImportError[] = [];
  let imported = 0;
  for (const { row, record } of read.records) {
    const parsed = await parseRow(readCells(record), {
      row,
      places,
      lookup: search,
      cepLookup: postal,
      dryRun,
    });
    if ('errors' in parsed) {
      errors.push(...parsed.errors);
      continue;
    }
    if (parsed.data.storeId && !placeIds.has(parsed.data.storeId)) {
      errors.push({ row, field: 'store', error: 'store_not_found' });
      continue;
    }
    if (dryRun) {
      imported += 1;
      continue;
    }
    const created = await createOrder(db, businessId, parsed.data, now);
    if ('error' in created) errors.push({ row, field: 'store', error: created.error });
    else imported += 1;
  }
  return { total: read.records.length, imported, errors, dryRun };
}
