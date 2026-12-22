import { MINUTE } from '../lib/time';

export const ORDER_STATUSES = [
  'pending',
  'assigned',
  'en_route_pickup',
  'picked_up',
  'en_route_dropoff',
  'arrived',
  'delivered',
  'failed',
  'canceled',
] as const;

export type StoredStatus = (typeof ORDER_STATUSES)[number];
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

export const ACTIVE_STATUSES = [
  'assigned',
  'en_route_pickup',
  'picked_up',
  'en_route_dropoff',
  'arrived',
] as const satisfies readonly StoredStatus[];

export const isActive = (status: StoredStatus): boolean =>
  (ACTIVE_STATUSES as readonly string[]).includes(status);
export const isOpen = (status: StoredStatus): boolean => status === 'pending' || isActive(status);

/** Allowed status transitions. Legacy shortcuts keep the previous app endpoints working. */
const TRANSITIONS: Record<StoredStatus, readonly StoredStatus[]> = {
  pending: ['assigned', 'canceled'],
  assigned: ['en_route_pickup', 'picked_up', 'assigned', 'pending', 'canceled', 'failed'],
  en_route_pickup: ['picked_up', 'assigned', 'pending', 'canceled', 'failed'],
  picked_up: ['en_route_dropoff', 'arrived', 'delivered', 'pending', 'canceled', 'failed'],
  en_route_dropoff: ['arrived', 'picked_up', 'delivered', 'pending', 'canceled', 'failed'],
  arrived: ['delivered', 'failed', 'canceled', 'pending'],
  delivered: [],
  failed: [],
  canceled: [],
};

export const canTransition = (from: StoredStatus, to: StoredStatus): boolean =>
  TRANSITIONS[from].includes(to);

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
  assign: ['pending', 'assigned', 'en_route_pickup', 'picked_up', 'en_route_dropoff', 'arrived'],
  pickup: ['assigned', 'en_route_pickup'],
  deliver: ['picked_up', 'en_route_dropoff', 'arrived'],
  cancel: ['pending', 'assigned', 'en_route_pickup', 'picked_up', 'en_route_dropoff', 'arrived'],
  report: ['assigned', 'en_route_pickup', 'picked_up', 'en_route_dropoff', 'arrived'],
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
  | 'en_route_pickup'
  | 'arrived_pickup'
  | 'picked_up'
  | 'en_route_dropoff'
  | 'arrived_dropoff'
  | 'arrived'
  | 'delivered'
  | 'pod'
  | 'failed'
  | 'canceled'
  | 'issue'
  | 'chat'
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
