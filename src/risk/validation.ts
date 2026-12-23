import { VEHICLES } from '../domain/orders';
import { MAX_BBOX_SPAN_DEG } from '../domain/region';
import { z } from 'zod';
import { DETOUR_CATEGORIES, isReasonOf, type DetourCategory } from './categories';
import { MANUAL_LEVELS } from './providers/manual-draw';

const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);

export const riskRouteInput = z.object({
  stops: z
    .array(z.object({ lat, lng, label: z.string().trim().max(120).optional() }))
    .min(2)
    .max(25),
  vehicle: z.enum(VEHICLES).default('moto'),
  departAt: z.number().int().positive().optional(),
});

export const zoneCreateInput = z
  .object({
    name: z.string().trim().min(2).max(80),
    level: z.enum(MANUAL_LEVELS),
    /** GeoJSON Polygon / MultiPolygon drawn on the map, or an imported document. */
    geometry: z.record(z.unknown()).optional(),
    format: z.enum(['geojson', 'kml']).optional(),
    data: z.string().max(1_000_000).optional(),
  })
  .refine((v) => (v.geometry === undefined) !== (v.data === undefined), {
    message: 'invalid_data',
  })
  .refine((v) => v.data === undefined || v.format !== undefined, { message: 'invalid_data' });

export const zonePatchInput = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  level: z.enum(MANUAL_LEVELS).optional(),
  geometry: z.record(z.unknown()).optional(),
});

export const detourInput = z
  .object({
    clientId: z.string().trim().min(8).max(100),
    category: z.enum(DETOUR_CATEGORIES as [DetourCategory, ...DetourCategory[]]),
    reason: z.string().trim().min(1).max(40),
    note: z.string().trim().max(200).optional(),
    lat,
    lng,
    accuracy: z.number().min(0).max(5000).optional(),
    orderId: z.string().uuid().optional(),
    routeId: z.string().uuid().optional(),
    at: z.number().int().positive(),
  })
  .refine((v) => isReasonOf(v.category, v.reason), { message: 'invalid_reason', path: ['reason'] })
  .refine((v) => v.reason !== 'free_note' || !!v.note, {
    message: 'missing_note',
    path: ['note'],
  });

/** `bbox=minLng,minLat,maxLng,maxLat`, at most `MAX_BBOX_SPAN_DEG` on a side. */
export function parseBBox(raw: string | undefined) {
  const [minLng, minLat, maxLng, maxLat] = (raw ?? '').split(',').map(Number);
  const values = [minLng, minLat, maxLng, maxLat];
  if (!raw || values.some((v) => v === undefined || !Number.isFinite(v))) return null;
  if (maxLng! <= minLng! || maxLat! <= minLat!) return null;
  if (Math.max(maxLng! - minLng!, maxLat! - minLat!) > MAX_BBOX_SPAN_DEG) return null;
  return { minLng: minLng!, minLat: minLat!, maxLng: maxLng!, maxLat: maxLat! };
}
