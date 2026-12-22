/*
 * The estimated arrival window shown before the driver starts the leg. It is deliberately coarse:
 * rounded to five minutes, at least seven minutes each way, and never tighter in heavy traffic.
 */
import { haversineM } from '../domain/geo';
import { SPEED_M_PER_MIN, type Vehicle } from '../domain/orders';
import { MINUTE } from '../lib/time';
import { hourlyFactor } from '../risk/traffic';

export const MIN_MARGIN_MIN = 7;
/** Straight line to street distance. */
const DETOUR = 1.35;
const MINUTES_PER_EARLIER_STOP = 10;
const STEP = 5 * MINUTE;

export interface ArrivalWindow {
  from: number;
  to: number;
  source: 'estimate';
}

export function arrivalWindow(
  order: { status: string; etaAt: number | null; dueAt: number; destLat: number; destLng: number },
  store: { lat: number; lng: number } | undefined,
  vehicle: Vehicle | undefined,
  stopsAway: number | null,
  now: number,
): ArrivalWindow {
  const factor = hourlyFactor(now);
  const meters = store ? haversineM(store, { lat: order.destLat, lng: order.destLng }) * DETOUR : 0;
  const drive = (meters / SPEED_M_PER_MIN[vehicle ?? 'moto']) * factor;
  const ahead = Math.max(0, (stopsAway ?? 1) - 1) * MINUTES_PER_EARLIER_STOP;
  // Unassigned loads only have their promised time to go by.
  const center =
    order.status === 'pending'
      ? Math.max(order.dueAt, now + drive * MINUTE)
      : Math.max(order.etaAt ?? now + (drive + ahead) * MINUTE, now);
  const margin = Math.max(MIN_MARGIN_MIN, 0.15 * (drive + ahead) * factor) * MINUTE;
  const from = Math.floor(Math.max(now, center - margin) / STEP) * STEP;
  return { from, to: Math.ceil((center + margin) / STEP) * STEP, source: 'estimate' };
}
