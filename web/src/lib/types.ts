export type Status =
  | 'pending'
  | 'assigned'
  | 'en_route_pickup'
  | 'picked_up'
  | 'en_route_dropoff'
  | 'arrived'
  | 'delivered'
  | 'failed'
  | 'canceled';
export type ShownStatus = Status | 'late';
/** 'bike' is legacy data only: it stays readable but is no longer offered. */
export type Vehicle = 'truck' | 'van' | 'car' | 'moto' | 'bike';
export type GpsSignal = 'mock_gps' | 'ip_mismatch' | 'impossible_speed';
export type Role = 'admin' | 'dispatcher' | 'viewer';

import type { AddressParts } from '../../../src/domain/address-fields';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface LineString {
  type: 'LineString';
  coordinates: [number, number][];
}

export type CourierState = 'invited' | 'pending' | 'active' | 'suspended' | 'revoked' | 'removed';

export interface Courier {
  id: string;
  name: string;
  firstName: string;
  phone: string;
  vehicle: Vehicle;
  capacityKg: number | null;
  capacityM3: number | null;
  /** Declared weight and volume of the loads held now. */
  cargo: { weightKg: number; volumeM3: number };
  state: CourierState;
  sharing: boolean;
  battery: number | null;
  lastSeenAt: number | null;
  position: (LatLng & { at: number; speedKmh: number | null; heading: number | null }) | null;
  inviteExpiresAt: number | null;
  photoUrl: string | null;
  gpsFlags: GpsSignal[];
  /** The route is in execution: changes to it wait for the driver. */
  onRoute?: boolean;
}

export type ProposalStatus =
  'pending' | 'accepted' | 'declined' | 'expired' | 'canceled' | 'replaced' | 'stale';

export interface Proposal {
  id: string;
  courierId: string;
  courierName: string;
  orderId: string | null;
  kind: 'add_order' | 'remove_order' | 'plan' | 'reorder';
  status: ProposalStatus;
  summary: {
    orderLabel: string | null;
    outcome: 'canceled' | 'pending' | 'failed' | 'reassign' | null;
    stops: { label: string; change: 'added' | 'moved' | null }[];
    removed: { label: string }[];
    distanceDeltaM: number | null;
    durationDeltaS: number | null;
    estimate: 'streets' | 'straight' | null;
  };
  proposedByName: string;
  createdAt: number;
  expiresAt: number;
  respondedAt: number | null;
  reason: string;
  note: string;
}

export type PlaceKind = 'store' | 'depot' | 'fixed';

export interface StoreRef extends LatLng, Partial<AddressParts> {
  id: string;
  name: string;
  address?: string;
  kind?: PlaceKind;
}

export interface Order extends Partial<AddressParts> {
  id: string;
  number: number;
  label: string;
  status: ShownStatus;
  storedStatus: Status;
  customer: string;
  customerPhone: string;
  address: string;
  region: string;
  note: string;
  store: StoreRef;
  dest: LatLng;
  weightKg: number | null;
  volumeM3: number | null;
  courier: Courier | null;
  etaMin: number | null;
  lateMin: number;
  locked: boolean;
  version: number;
  trackPath: string | null;
  etaAt: number | null;
  slaState: string;
  createdAt: number;
  dueAt: number;
  assignedAt: number | null;
  deliveredAt: number | null;
  failureReason: string;
  failureCode: string;
  paidCents: number;
}

export interface Payment {
  id: string;
  status: string;
  method: string;
  amountCents: number;
  currency: string;
  checkoutUrl: string | null;
  pixCode: string | null;
  createdAt: number;
}

export interface Pod {
  receivedBy: string;
  lat: number | null;
  lng: number | null;
  capturedAt: number;
  photoUrl: string;
  signatureUrl: string;
}

export interface OrderDetail extends Order {
  events: { type: string; at: number; detail: string }[];
  pod: Pod | null;
  payments: Payment[];
  receivedBy: string;
  distanceM: number | null;
}

export interface OrdersResponse {
  now: number;
  orders: Order[];
  couriers: Courier[];
  stores: StoreRef[];
  payments: { enabled: boolean; feeCents: number; currency: string; subscriptionEnabled: boolean };
}

export interface ChatMessage {
  id: string;
  orderId: string | null;
  courierId: string;
  sender: 'dispatch' | 'courier';
  body: string;
  at: number;
  kind?: 'text' | 'audio';
  durationMs?: number | null;
}

export interface Alert {
  id: string;
  orderId: string | null;
  courierId: string | null;
  type:
    | 'sla_risk'
    | 'late'
    | 'geofence'
    | 'courier_stopped'
    | 'infeasible_window'
    | 'detour'
    | 'gps_fraud';
  severity: string;
  data: Record<string, unknown>;
  status: 'open' | 'acknowledged' | 'resolved';
  createdAt: number;
}

export interface Occurrence {
  id: string;
  reason: string;
  note: string;
  at?: number;
  createdAt?: number;
  photoUrl?: string | null;
}

export interface PlanStop extends LatLng, Partial<AddressParts> {
  order: number;
  seq?: number;
  type: 'start' | 'end' | 'pickup' | 'dropoff' | 'single';
  id: string;
  label: string;
  orderId?: string | null;
  readyFrom?: number | null;
  dueBy?: number | null;
  serviceMinutes: number;
  eta: number;
  serviceStart: number;
  waitMs: number;
  marginMin: number | null;
  feasible: boolean;
  reason: string;
  legDistanceM: number;
  legDurationS: number;
}

export interface PlanResult {
  departureAt: number;
  stops: PlanStop[];
  geometry: LineString;
  geometrySource: 'osrm' | 'geodesic';
  distanceM: number;
  durationS: number;
  feasible: boolean;
  planId?: string;
}

export interface SavedPlan {
  id: string;
  name: string;
  status: 'draft' | 'assigned' | 'acknowledged';
  assignedCourierId: string | null;
  assignedAt: number | null;
  updatedAt: number | null;
  acknowledgedAt: number | null;
  distanceM: number;
  durationS: number;
  departureAt: number;
  stopCount: number;
  feasible: boolean;
  createdAt: number;
}

export interface PlanDetail extends Omit<SavedPlan, 'stopCount' | 'feasible' | 'updatedAt'> {
  result: PlanResult | null;
  /** The stop list as it stands now, including changes made after the calculation. */
  stops: { type: PlanStop['type']; orderId: string | null }[];
}

export interface Replay {
  courierId: string;
  planId: string;
  planName: string;
  planned: { geometry: LineString | null; distanceM: number | null };
  trail: (LatLng & { at: number })[];
  totals: {
    plannedDistanceM: number;
    plannedDurationS: number;
    traveledDistanceM: number;
    traveledDurationS: number;
    startAt: number | null;
    endAt: number | null;
    pointCount: number;
  };
}

export interface Tracking {
  label: string;
  status: Status;
  shownStatus: ShownStatus;
  customer: string;
  destination: LatLng & { address: string };
  pickup: (LatLng & { name: string }) | null;
  courier: { name: string; vehicle: Vehicle } | null;
  position: (LatLng & { at: number }) | null;
  stopsAway: number | null;
  etaAt: number | null;
  etaMin: number | null;
  timeline: { type: string; at: number }[];
  receivedBy: string | null;
  deliveryCode: string | null;
  /** Courier position and ETA exist only after the drop-off leg starts. */
  liveTracking: boolean;
  window: { from: number; to: number; source: 'estimate' } | null;
}

export interface AppConfig {
  demo: boolean;
  mapStyleUrl: string;
  mapStyleDarkUrl: string;
  courierAppUrl: string | null;
  subscription: { priceCents: number; currency: string } | null;
}
