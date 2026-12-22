import { MINUTE } from '../lib/time';

export type StoredStatus = 'pending' | 'assigned' | 'picked_up' | 'delivered' | 'canceled';
/** What the board shows: "late" is an active order past its promised time. */
export type ShownStatus = StoredStatus | 'late';
export type Vehicle = 'bike' | 'moto';

/** Promised delivery window counted from the moment the order is created. */
export const PROMISE_MS = 30 * MINUTE;
/** Orders a courier may carry at once. */
export const MAX_ACTIVE_PER_COURIER = 3;
export const CODE_ATTEMPTS = 3;
/** Average speed per vehicle, meters per minute (15 and 28 km/h). */
export const SPEED_M_PER_MIN: Record<Vehicle, number> = { bike: 250, moto: 467 };

export const isActive = (status: StoredStatus): boolean =>
  status === 'assigned' || status === 'picked_up';
export const isOpen = (status: StoredStatus): boolean => status === 'pending' || isActive(status);

export function shownStatus(status: StoredStatus, dueAt: number, now: number): ShownStatus {
  return isActive(status) && now > dueAt ? 'late' : status;
}

/** Minutes late (>0) for an active order past its due time, otherwise 0. */
export function minutesLate(status: StoredStatus, dueAt: number, now: number): number {
  return isActive(status) && now > dueAt ? Math.ceil((now - dueAt) / MINUTE) : 0;
}

export function etaMinutes(remainingM: number, vehicle: Vehicle): number {
  return Math.max(1, Math.ceil(remainingM / SPEED_M_PER_MIN[vehicle]));
}

export type OrderAction = 'assign' | 'pickup' | 'deliver' | 'cancel' | 'report';

const ALLOWED: Record<OrderAction, readonly StoredStatus[]> = {
  assign: ['pending', 'assigned', 'picked_up'],
  pickup: ['assigned'],
  deliver: ['picked_up'],
  cancel: ['pending', 'assigned', 'picked_up'],
  report: ['assigned', 'picked_up'],
};

export const canDo = (action: OrderAction, status: StoredStatus): boolean =>
  ALLOWED[action].includes(status);

export const randomCode = (): string =>
  String(crypto.getRandomValues(new Uint32Array(1))[0] ?? 0)
    .slice(-4)
    .padStart(4, '0');

export type EventType =
  | 'created'
  | 'assigned'
  | 'reassigned'
  | 'unassigned'
  | 'picked_up'
  | 'delivered'
  | 'canceled'
  | 'issue'
  | 'locked'
  | 'payment';

export interface Candidate {
  courierId: string;
  distanceM: number;
  activeCount: number;
  paused: boolean;
}

/** Closest first; paused couriers go last so the dispatcher sees them but cannot pick them. */
export function rankCandidates<T extends Candidate>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => Number(a.paused) - Number(b.paused) || a.distanceM - b.distanceM);
}
