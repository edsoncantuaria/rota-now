import { and, asc, desc, eq, gte } from 'drizzle-orm';
import type { z } from 'zod';
import { filledParts, partsOf, searchQuery, type AddressParts } from '../domain/address-fields';
import { haversineM, type LatLng } from '../domain/geo';
import {
  evaluatePdptwOrder,
  pdptwNode,
  solvePdptw,
  type PdptwMatrix,
  type PdptwNode,
  type PdptwSolution,
  type PdptwStopType,
} from '../domain/pdptw';
import {
  matrixPoints,
  routePoints,
  solveOpenTsp,
  type GeoLineString,
  type RouteResult,
  type RouteSource,
} from '../domain/routing';
import type { optimizeInput, routePlanInput } from '../domain/validation';
import type { AppDb } from '../db/client';
import { courierTrackPoints, couriers, routePlanStops, routePlans } from '../db/schema';
import type { Env } from '../env';
import { newId } from '../lib/crypto';
import { notify } from '../live/notify';
import { createAlert } from './alerts';
import { geocodeConfig, searchAddress } from './geocode';
import { insertStops, ordersOf, planFinished } from './route-state';

type PlanInput = z.infer<typeof routePlanInput>;
type OptimizeInput = z.infer<typeof optimizeInput>;
type PlanPlace = z.infer<typeof routePlanInput>['start'];

export interface ResolvedPlace {
  lat: number;
  lng: number;
  label: string;
  address?: string;
  parts?: Partial<AddressParts>;
}

export type PlaceResult =
  { ok: true; place: ResolvedPlace } | { ok: false; error: 'geocode_failed' | 'place_not_found' };

async function resolvePlace(env: Env, place: PlanPlace): Promise<PlaceResult> {
  const address = place.address?.trim();
  const parts = filledParts(place);
  if (place.lat !== undefined && place.lng !== undefined) {
    return {
      ok: true,
      place: {
        lat: place.lat,
        lng: place.lng,
        label: place.label ?? address ?? `${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}`,
        ...(address ? { address } : {}),
        parts,
      },
    };
  }
  if (!address) return { ok: false, error: 'place_not_found' };
  // Complement and postal code only confuse a geocoder.
  const query = parts.street ? searchQuery(place) : address;
  const results = await searchAddress(geocodeConfig(env), query);
  if (results === null) return { ok: false, error: 'geocode_failed' };
  const first = results[0];
  if (!first) return { ok: false, error: 'place_not_found' };
  return {
    ok: true,
    place: {
      lat: first.lat,
      lng: first.lng,
      label: place.label ?? first.label ?? address,
      address,
      parts,
    },
  };
}

interface ResolvedNode extends PdptwNode {
  readyFrom?: number;
  dueBy?: number;
}

export interface PlannedLeg {
  from: number;
  to: number;
  geometry: GeoLineString;
  distanceM: number;
  durationS: number;
  source: RouteSource;
}

export interface PlannedStop extends Partial<AddressParts> {
  order: number;
  type: PdptwStopType;
  id: string;
  label: string;
  lat: number;
  lng: number;
  pairId?: string;
  orderId?: string;
  readyFrom?: number;
  dueBy?: number;
  serviceMinutes: number;
  eta: number;
  serviceStart: number;
  waitMs: number;
  marginMin: number | null;
  feasible: boolean;
  reason: string;
  legDistanceM: number;
  legDurationS: number;
  legGeometry: GeoLineString | null;
  legSource: RouteSource | null;
}

export interface PlanResult {
  departureAt: number;
  stops: PlannedStop[];
  legs: PlannedLeg[];
  geometry: GeoLineString;
  geometrySource: RouteSource;
  source: RouteSource;
  distanceM: number;
  durationS: number;
  travelDurationS: number;
  feasible: boolean;
  infeasibleReason: string;
}

export type BuildPlanResult =
  { ok: true; result: PlanResult } | { ok: false; error: 'geocode_failed' | 'place_not_found' };

function mergeGeometries(geometries: readonly GeoLineString[], fallback: LatLng[]): GeoLineString {
  const coordinates: [number, number][] = [];
  for (const geometry of geometries) {
    for (const pair of geometry.coordinates) {
      const last = coordinates[coordinates.length - 1];
      if (last && last[0] === pair[0] && last[1] === pair[1]) continue;
      coordinates.push(pair);
    }
  }
  if (coordinates.length === 0)
    return { type: 'LineString', coordinates: fallback.map((p) => [p.lng, p.lat]) };
  return { type: 'LineString', coordinates };
}

interface VroomAnswer {
  routes?: {
    steps?: {
      type?: string;
      id?: string | number;
      job?: string | number;
      pickup?: string | number;
      delivery?: string | number;
    }[];
  }[];
}

async function vroomOrder(
  env: Env,
  nodes: readonly ResolvedNode[],
  matrix: PdptwMatrix,
  departureAt: number,
): Promise<number[] | null> {
  const base = env.VROOM_BASE_URL;
  if (!base || nodes.length > 40) return null;
  const start = nodes.find((n) => n.type === 'start');
  const end = nodes.find((n) => n.type === 'end');
  if (!start) return null;
  const jobs = nodes
    .map((node, index) => ({ node, index }))
    .filter(({ node }) => node.type === 'single')
    .map(({ node, index }) => ({
      id: `s${index}`,
      location: [node.lng, node.lat],
      service: node.serviceMinutes * 60,
      ...(node.readyFrom !== undefined || node.dueBy !== undefined
        ? { time_windows: [[node.readyFrom ?? 0, node.dueBy ?? 86_400_000]] }
        : {}),
    }));
  const shipments = nodes
    .map((node, index) => ({ node, index }))
    .filter(({ node }) => node.type === 'pickup')
    .flatMap(({ node, index }) => {
      const dropIndex = nodes.findIndex(
        (candidate) =>
          candidate.type === 'dropoff' &&
          ((node.pairId !== undefined && candidate.pairId === node.pairId) ||
            (node.pairId === undefined && candidate.id === node.id)),
      );
      const drop = nodes[dropIndex];
      if (!drop) return [];
      const window = (item: ResolvedNode) =>
        item.readyFrom !== undefined || item.dueBy !== undefined
          ? { time_windows: [[item.readyFrom ?? departureAt, item.dueBy ?? 86_400_000]] }
          : {};
      return [
        {
          pickup: {
            id: `p${index}`,
            location: [node.lng, node.lat],
            service: node.serviceMinutes * 60,
            ...window(node),
          },
          dropoff: {
            id: `d${dropIndex}`,
            location: [drop.lng, drop.lat],
            service: drop.serviceMinutes * 60,
            ...window(drop),
          },
        },
      ];
    });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const response = await fetch(`${base.replace(/\/+$/, '')}/`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        vehicles: [
          {
            id: 0,
            profile: 'driving',
            start: [start.lng, start.lat],
            ...(end ? { end: [end.lng, end.lat] } : {}),
            time_window: [departureAt, departureAt + 7 * 24 * 60 * 60_000],
            ...(matrix.source === 'osrm'
              ? {
                  costs: {
                    matrices: {
                      duration: matrix.durationsS,
                      distance: matrix.distancesM,
                    },
                  },
                }
              : {}),
          },
        ],
        jobs,
        shipments,
      }),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data = (await response.json()) as VroomAnswer;
    const steps = data.routes?.[0]?.steps;
    if (!Array.isArray(steps)) return null;
    const picked: number[] = [];
    for (const step of steps) {
      if (step.type === 'start') continue;
      if (step.type === 'end') continue;
      if (step.type === 'job' && typeof step.id === 'string') {
        const index = Number(step.id.slice(1));
        if (Number.isInteger(index)) picked.push(index);
      } else if (step.type === 'pickup' && typeof step.id === 'string') {
        const index = Number(step.id.slice(1));
        if (Number.isInteger(index)) picked.push(index);
      } else if (step.type === 'delivery' && typeof step.id === 'string') {
        const index = Number(step.id.slice(1));
        if (Number.isInteger(index)) picked.push(index);
      }
    }
    const startIndex = nodes.findIndex((n) => n.type === 'start');
    const endIndex = nodes.findIndex((n) => n.type === 'end');
    const order: number[] = [];
    if (startIndex >= 0) order.push(startIndex);
    order.push(...picked);
    if (endIndex >= 0) order.push(endIndex);
    if (order.length !== nodes.length || new Set(order).size !== nodes.length) return null;
    return order;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function buildPlan(env: Env, input: PlanInput, now: number): Promise<BuildPlanResult> {
  const vehicle = input.vehicle ?? 'moto';
  const departureAt = input.departureAt ?? now;
  const startResolved = await resolvePlace(env, input.start);
  if (!startResolved.ok) return startResolved;
  const start = startResolved.place;
  let end: ResolvedPlace;
  const rawEnd = input.end;
  const wantsReturn =
    !rawEnd || input.returnToStart === true || ('mode' in rawEnd && rawEnd.mode === 'return');
  if (wantsReturn) {
    end = { lat: start.lat, lng: start.lng, label: 'Retorno ao início' };
  } else if (rawEnd && !('mode' in rawEnd)) {
    const resolved = await resolvePlace(env, rawEnd);
    if (!resolved.ok) return resolved;
    end = resolved.place;
  } else {
    end = { lat: start.lat, lng: start.lng, label: 'Retorno ao início' };
  }
  const nodes: ResolvedNode[] = [
    pdptwNode({
      id: 'start',
      type: 'start',
      lat: start.lat,
      lng: start.lng,
      label: input.start.label ?? start.label,
      readyFrom: input.start.readyFrom,
      dueBy: input.start.dueBy,
      serviceMinutes: input.start.serviceMinutes ?? 0,
    }),
  ];
  // The address pieces travel beside the solver, by node id.
  const pieces = new Map<string, Partial<AddressParts>>([['start', start.parts ?? {}]]);
  pieces.set('end', end.parts ?? start.parts ?? {});
  for (let i = 0; i < input.items.length; i += 1) {
    const item = input.items[i] as PlanInput['items'][number];
    const pairId = item.id ?? `item-${i + 1}`;
    const pickup = await resolvePlace(env, item.pickup);
    if (!pickup.ok) return pickup;
    const dropoff = await resolvePlace(env, item.dropoff);
    if (!dropoff.ok) return dropoff;
    pieces.set(`pickup:${pairId}`, pickup.place.parts ?? {});
    pieces.set(`dropoff:${pairId}`, dropoff.place.parts ?? {});
    nodes.push(
      pdptwNode({
        id: `pickup:${pairId}`,
        type: 'pickup',
        pairId,
        lat: pickup.place.lat,
        lng: pickup.place.lng,
        label: item.pickup.label ?? pickup.place.label,
        orderId: item.orderId,
        readyFrom: item.pickup.readyFrom,
        dueBy: item.pickup.dueBy,
        serviceMinutes: item.pickup.serviceMinutes,
      }),
    );
    nodes.push(
      pdptwNode({
        id: `dropoff:${pairId}`,
        type: 'dropoff',
        pairId,
        lat: dropoff.place.lat,
        lng: dropoff.place.lng,
        label: item.dropoff.label ?? dropoff.place.label,
        orderId: item.orderId,
        readyFrom: item.dropoff.readyFrom,
        dueBy: item.dropoff.dueBy,
        serviceMinutes: item.dropoff.serviceMinutes,
      }),
    );
  }
  for (let i = 0; i < input.singles.length; i += 1) {
    const single = input.singles[i] as PlanInput['singles'][number];
    const resolved = await resolvePlace(env, single);
    if (!resolved.ok) return resolved;
    pieces.set(`single:${single.type ?? 'stop'}:${i + 1}`, resolved.place.parts ?? {});
    nodes.push(
      pdptwNode({
        id: `single:${single.type ?? 'stop'}:${i + 1}`,
        type: 'single',
        lat: resolved.place.lat,
        lng: resolved.place.lng,
        label: single.label ?? resolved.place.label,
        orderId: single.orderId,
        readyFrom: single.readyFrom,
        dueBy: single.dueBy,
        serviceMinutes: single.serviceMinutes,
      }),
    );
  }
  nodes.push(
    pdptwNode({
      id: 'end',
      type: 'end',
      lat: end.lat,
      lng: end.lng,
      label: rawEnd && !('mode' in rawEnd) ? (rawEnd.label ?? end.label) : 'Retorno ao início',
    }),
  );
  const matrix = await matrixPoints(env, nodes, { vehicle });
  let solution: PdptwSolution | null = null;
  if (env.VROOM_BASE_URL) {
    const vroom = await vroomOrder(env, nodes, matrix, departureAt);
    if (vroom) solution = evaluatePdptwOrder(nodes, matrix, vroom, { departureAt });
  }
  if (!solution) solution = solvePdptw(nodes, matrix, { departureAt });
  const legs: PlannedLeg[] = [];
  const legByTo = new Map<number, { route: RouteResult; from: number; to: number }>();
  for (let i = 1; i < solution.order.length; i += 1) {
    const fromIndex = solution.order[i - 1] as number;
    const toIndex = solution.order[i] as number;
    const fromNode = nodes[fromIndex] as ResolvedNode;
    const toNode = nodes[toIndex] as ResolvedNode;
    const route = await routePoints(env, [fromNode, toNode], { vehicle });
    legByTo.set(toIndex, { route, from: fromIndex, to: toIndex });
    legs.push({
      from: fromIndex,
      to: toIndex,
      geometry: route.geometry,
      distanceM: route.distanceM,
      durationS: route.durationS,
      source: route.source,
    });
  }
  let distanceM = 0;
  let travelDurationS = 0;
  for (const leg of legs) {
    distanceM += leg.distanceM;
    travelDurationS += leg.durationS;
  }
  const stops: PlannedStop[] = solution.stops.map((stop) => {
    const index = solution.order[stop.order - 1] as number;
    const legInfo = legByTo.get(index);
    return {
      ...pieces.get(stop.id),
      order: stop.order,
      type: stop.type,
      id: stop.id,
      label: stop.label,
      lat: stop.lat,
      lng: stop.lng,
      ...(stop.pairId ? { pairId: stop.pairId } : {}),
      ...(stop.orderId ? { orderId: stop.orderId } : {}),
      ...(stop.readyFrom !== undefined ? { readyFrom: stop.readyFrom } : {}),
      ...(stop.dueBy !== undefined ? { dueBy: stop.dueBy } : {}),
      serviceMinutes: stop.serviceMinutes,
      eta: stop.arrivalAt,
      serviceStart: stop.serviceStartAt,
      waitMs: stop.waitMs,
      marginMin: stop.marginMin,
      feasible: stop.feasible,
      reason: stop.reason,
      legDistanceM: legInfo?.route.distanceM ?? 0,
      legDurationS: legInfo?.route.durationS ?? 0,
      legGeometry: legInfo?.route.geometry ?? null,
      legSource: legInfo?.route.source ?? null,
    };
  });
  const geometry = mergeGeometries(
    legs.map((leg) => leg.geometry),
    nodes.map((node) => ({ lat: node.lat, lng: node.lng })),
  );
  const geometrySource: RouteSource =
    legs.length > 0 && legs.every((leg) => leg.source === 'osrm') ? 'osrm' : 'geodesic';
  return {
    ok: true,
    result: {
      departureAt,
      stops,
      legs,
      geometry,
      geometrySource,
      source: matrix.source,
      distanceM: Math.round(distanceM),
      durationS: solution.totalDurationS,
      travelDurationS: Math.round(travelDurationS),
      feasible: solution.feasible,
      infeasibleReason: solution.infeasibleReason,
    },
  };
}

function stopToRow(
  planId: string,
  businessId: string,
  stop: PlannedStop,
): typeof routePlanStops.$inferInsert {
  return {
    ...partsOf(stop),
    id: newId(),
    planId,
    businessId,
    seq: stop.order,
    type: stop.type,
    label: stop.label,
    lat: stop.lat,
    lng: stop.lng,
    orderId: stop.orderId ?? null,
    pairId: stop.pairId ?? null,
    readyFrom: stop.readyFrom ?? null,
    dueBy: stop.dueBy ?? null,
    serviceMinutes: stop.serviceMinutes,
    eta: stop.eta,
    serviceStart: stop.serviceStart,
    waitMs: stop.waitMs,
    marginMin: stop.marginMin,
    feasible: stop.feasible ? 1 : 0,
    infeasibleReason: stop.reason,
    legGeometryJson: stop.legGeometry ? JSON.stringify(stop.legGeometry) : null,
    legDistanceM: stop.legDistanceM,
    legDurationS: stop.legDurationS,
  };
}

export async function savePlan(
  db: AppDb,
  env: Env,
  businessId: string,
  userId: string,
  input: PlanInput,
  result: PlanResult,
  now: number,
): Promise<{ id: string }> {
  const id = newId();
  await db.insert(routePlans).values({
    id,
    businessId,
    name: input.name ?? `Plano ${new Date(now).toISOString().slice(0, 16).replace('T', ' ')}`,
    requestJson: JSON.stringify(input),
    resultJson: JSON.stringify(result),
    geometryJson: JSON.stringify(result.geometry),
    distanceM: result.distanceM,
    durationS: result.durationS,
    source: result.source,
    departureAt: result.departureAt,
    createdBy: userId,
    status: 'draft',
    createdAt: now,
  });
  await insertStops(
    db,
    result.stops.map((stop) => stopToRow(id, businessId, stop)),
  );
  if (!result.feasible)
    await createAlert(
      db,
      env,
      businessId,
      {
        type: 'infeasible_window',
        severity: 'warning',
        message: `Plano com janela inviável: ${result.infeasibleReason}`,
        data: { planId: id, reason: result.infeasibleReason },
        dedupeKey: `infeasible_window:${id}`,
      },
      now,
    );
  return { id };
}

export async function listPlans(db: AppDb, businessId: string) {
  const rows = await db
    .select()
    .from(routePlans)
    .where(eq(routePlans.businessId, businessId))
    .orderBy(desc(routePlans.createdAt))
    .limit(200)
    .all();
  return rows.map((row) => {
    let feasible = true;
    let infeasibleReason = '';
    let stopCount = 0;
    try {
      const parsed = JSON.parse(row.resultJson) as {
        feasible?: boolean;
        infeasibleReason?: string;
        stops?: unknown[];
      };
      feasible = parsed.feasible ?? true;
      infeasibleReason = parsed.infeasibleReason ?? '';
      stopCount = parsed.stops?.length ?? 0;
    } catch {
      feasible = true;
    }
    return {
      id: row.id,
      name: row.name,
      status: row.status,
      assignedCourierId: row.assignedCourierId,
      assignedAt: row.assignedAt,
      acknowledgedAt: row.acknowledgedAt,
      updatedAt: row.updatedAt,
      distanceM: row.distanceM,
      durationS: row.durationS,
      source: row.source,
      departureAt: row.departureAt,
      stopCount,
      feasible,
      infeasibleReason,
      createdAt: row.createdAt,
    };
  });
}

export async function getPlan(db: AppDb, businessId: string, planId: string) {
  const plan = await db
    .select()
    .from(routePlans)
    .where(and(eq(routePlans.id, planId), eq(routePlans.businessId, businessId)))
    .get();
  if (!plan) return null;
  const stops = await db
    .select()
    .from(routePlanStops)
    .where(eq(routePlanStops.planId, planId))
    .orderBy(asc(routePlanStops.seq))
    .all();
  let result: unknown = null;
  let geometry: unknown = null;
  let request: unknown = null;
  try {
    result = JSON.parse(plan.resultJson);
    geometry = plan.geometryJson ? JSON.parse(plan.geometryJson) : null;
    request = JSON.parse(plan.requestJson);
  } catch {
    result = null;
  }
  return {
    id: plan.id,
    name: plan.name,
    status: plan.status,
    assignedCourierId: plan.assignedCourierId,
    assignedAt: plan.assignedAt,
    acknowledgedAt: plan.acknowledgedAt,
    distanceM: plan.distanceM,
    durationS: plan.durationS,
    source: plan.source,
    departureAt: plan.departureAt,
    createdAt: plan.createdAt,
    request,
    result,
    geometry,
    stops: stops.map((stop) => ({
      ...filledParts(stop),
      id: stop.id,
      seq: stop.seq,
      type: stop.type,
      label: stop.label,
      lat: stop.lat,
      lng: stop.lng,
      orderId: stop.orderId,
      pairId: stop.pairId,
      readyFrom: stop.readyFrom,
      dueBy: stop.dueBy,
      serviceMinutes: stop.serviceMinutes,
      eta: stop.eta,
      serviceStart: stop.serviceStart,
      waitMs: stop.waitMs,
      marginMin: stop.marginMin,
      feasible: stop.feasible === 1,
      reason: stop.infeasibleReason,
      legGeometry: stop.legGeometryJson ? JSON.parse(stop.legGeometryJson) : null,
      legDistanceM: stop.legDistanceM,
      legDurationS: stop.legDurationS,
    })),
  };
}

export async function assignPlan(
  db: AppDb,
  env: Env,
  businessId: string,
  planId: string,
  courierId: string,
  now: number,
): Promise<'ok' | 'not_found' | 'courier_unavailable'> {
  const plan = await db
    .select()
    .from(routePlans)
    .where(and(eq(routePlans.id, planId), eq(routePlans.businessId, businessId)))
    .get();
  if (!plan) return 'not_found';
  const courier = await db
    .select()
    .from(couriers)
    .where(and(eq(couriers.id, courierId), eq(couriers.businessId, businessId)))
    .get();
  if (!courier || courier.state !== 'active') return 'courier_unavailable';
  await db
    .update(routePlans)
    .set({
      assignedCourierId: courierId,
      assignedAt: now,
      acknowledgedAt: null,
      status: 'assigned',
    })
    .where(eq(routePlans.id, planId));
  const stops = await db
    .select()
    .from(routePlanStops)
    .where(eq(routePlanStops.planId, planId))
    .orderBy(asc(routePlanStops.seq))
    .all();
  await notify(
    env,
    businessId,
    {
      type: 'assignment',
      courierId,
      planId,
      assignedAt: now,
      stops: stops.map((stop) => ({
        ...filledParts(stop),
        seq: stop.seq,
        type: stop.type,
        label: stop.label,
        lat: stop.lat,
        lng: stop.lng,
        orderId: stop.orderId,
        eta: stop.eta,
        dueBy: stop.dueBy,
        serviceMinutes: stop.serviceMinutes,
      })),
    },
    { channels: ['courier'], courierId },
  );
  return 'ok';
}

export async function courierAssignedPlan(db: AppDb, businessId: string, courierId: string) {
  const plan = await db
    .select()
    .from(routePlans)
    .where(and(eq(routePlans.businessId, businessId), eq(routePlans.assignedCourierId, courierId)))
    .orderBy(desc(routePlans.assignedAt))
    .get();
  if (!plan) return null;
  const stops = await db
    .select()
    .from(routePlanStops)
    .where(eq(routePlanStops.planId, plan.id))
    .orderBy(asc(routePlanStops.seq))
    .all();
  const byId = await ordersOf(
    db,
    businessId,
    stops.flatMap((s) => (s.orderId ? [s.orderId] : [])),
  );
  if (planFinished(stops, byId, courierId)) return null;
  const done = (stop: (typeof stops)[number]): boolean => {
    const order = stop.orderId ? byId.get(stop.orderId) : undefined;
    if (!order) return false;
    if (stop.type === 'pickup')
      return !['assigned', 'en_route_pickup', 'pending'].includes(order.status);
    return order.status === 'delivered' || order.status === 'failed';
  };
  return {
    id: plan.id,
    name: plan.name,
    status: plan.status,
    assignedAt: plan.assignedAt,
    acknowledgedAt: plan.acknowledgedAt,
    distanceM: plan.distanceM,
    durationS: plan.durationS,
    source: plan.source,
    geometry: plan.geometryJson ? (JSON.parse(plan.geometryJson) as unknown) : null,
    stops: stops.map((stop) => ({
      ...filledParts(stop),
      id: stop.id,
      seq: stop.seq,
      type: stop.type,
      label: stop.label,
      lat: stop.lat,
      lng: stop.lng,
      orderId: stop.orderId,
      completed: done(stop),
      eta: stop.eta,
      serviceStart: stop.serviceStart,
      waitMs: stop.waitMs,
      dueBy: stop.dueBy,
      serviceMinutes: stop.serviceMinutes,
      feasible: stop.feasible === 1,
      reason: stop.infeasibleReason,
    })),
  };
}

export async function acknowledgePlan(
  db: AppDb,
  env: Env,
  businessId: string,
  courierId: string,
  planId: string,
  now: number,
): Promise<'ok' | 'not_found' | 'invalid_state'> {
  const plan = await db
    .select()
    .from(routePlans)
    .where(
      and(
        eq(routePlans.id, planId),
        eq(routePlans.businessId, businessId),
        eq(routePlans.assignedCourierId, courierId),
      ),
    )
    .get();
  if (!plan) return 'not_found';
  if (plan.status !== 'assigned' && plan.status !== 'acknowledged') return 'invalid_state';
  await db
    .update(routePlans)
    .set({ acknowledgedAt: now, status: 'acknowledged' })
    .where(eq(routePlans.id, planId));
  await notify(
    env,
    businessId,
    { type: 'route_ack', courierId, planId, acknowledgedAt: now },
    { channels: ['dispatch'] },
  );
  return 'ok';
}

export type OptimizeResult =
  | {
      ok: true;
      result: {
        source: RouteSource;
        geometrySource: RouteSource;
        stops: {
          order: number;
          id: string;
          label: string;
          lat: number;
          lng: number;
          orderId?: string;
          eta: number;
          legDistanceM: number;
          legDurationS: number;
        }[];
        geometry: GeoLineString;
        distanceM: number;
        durationS: number;
      };
    }
  | { ok: false; error: 'geocode_failed' | 'place_not_found' };

export async function optimizeStops(
  env: Env,
  input: OptimizeInput,
  now: number,
): Promise<OptimizeResult> {
  const vehicle = input.vehicle ?? 'moto';
  const points: { lat: number; lng: number; id: string; label: string; orderId?: string }[] = [];
  let startIndex: number | undefined;
  let endIndex: number | undefined;
  if (input.start) {
    const resolved = await resolvePlace(env, input.start);
    if (!resolved.ok) return resolved;
    startIndex = points.length;
    points.push({
      lat: resolved.place.lat,
      lng: resolved.place.lng,
      id: input.start.id ?? 'start',
      label: input.start.label ?? resolved.place.label,
      ...(input.start.orderId ? { orderId: input.start.orderId } : {}),
    });
  }
  for (let i = 0; i < input.stops.length; i += 1) {
    const stop = input.stops[i] as OptimizeInput['stops'][number];
    const resolved = await resolvePlace(env, stop);
    if (!resolved.ok) return resolved;
    points.push({
      lat: resolved.place.lat,
      lng: resolved.place.lng,
      id: stop.id ?? stringifiedId(i),
      label: stop.label ?? resolved.place.label,
      ...(stop.orderId ? { orderId: stop.orderId } : {}),
    });
  }
  if (input.end) {
    const resolved = await resolvePlace(env, input.end);
    if (!resolved.ok) return resolved;
    endIndex = points.length;
    points.push({
      lat: resolved.place.lat,
      lng: resolved.place.lng,
      id: input.end.id ?? 'end',
      label: input.end.label ?? resolved.place.label,
      ...(input.end.orderId ? { orderId: input.end.orderId } : {}),
    });
  } else if (input.roundtrip && startIndex !== undefined) {
    const startPoint = points[startIndex] as (typeof points)[number];
    endIndex = points.length;
    points.push({
      lat: startPoint.lat,
      lng: startPoint.lng,
      id: 'end',
      label: 'Retorno ao início',
    });
  }
  const matrix = await matrixPoints(env, points, { vehicle });
  const order = solveOpenTsp(matrix.durationsS, {
    startIndex,
    endIndex,
    closed: false,
  });
  let distanceM = 0;
  let durationS = 0;
  const stops: {
    order: number;
    id: string;
    label: string;
    lat: number;
    lng: number;
    orderId?: string;
    eta: number;
    legDistanceM: number;
    legDurationS: number;
  }[] = [];
  for (let seq = 0; seq < order.length; seq += 1) {
    const index = order[seq] as number;
    const point = points[index] as (typeof points)[number];
    const prev = seq > 0 ? (order[seq - 1] as number) : null;
    const legDistance = prev === null ? 0 : (matrix.distancesM[prev]?.[index] ?? 0);
    const legDuration = prev === null ? 0 : (matrix.durationsS[prev]?.[index] ?? 0);
    distanceM += legDistance;
    durationS += legDuration;
    if (index === startIndex || index === endIndex) continue;
    stops.push({
      order: stops.length + 1,
      id: point.id,
      label: point.label,
      lat: point.lat,
      lng: point.lng,
      ...(point.orderId ? { orderId: point.orderId } : {}),
      eta: now + Math.round(durationS * 1000),
      legDistanceM: Math.round(legDistance),
      legDurationS: Math.round(legDuration),
    });
  }
  const route = await routePoints(
    env,
    order.map((index) => points[index] as LatLng),
    { vehicle },
  );
  return {
    ok: true,
    result: {
      source: matrix.source,
      geometrySource: route.source,
      stops,
      geometry: route.geometry,
      distanceM: Math.round(distanceM),
      durationS: Math.round(durationS),
    },
  };
}

const stringifiedId = (index: number): string => `stop-${index + 1}`;

/** Planned route geometry of a courier paired with the GPS trail recorded after assignment. */
export async function courierReplay(
  db: AppDb,
  businessId: string,
  courierId: string,
  planId: string | undefined,
  now: number,
) {
  const courier = await db
    .select({ id: couriers.id, name: couriers.name })
    .from(couriers)
    .where(and(eq(couriers.id, courierId), eq(couriers.businessId, businessId)))
    .get();
  if (!courier) return null;
  const plan = planId
    ? await db
        .select()
        .from(routePlans)
        .where(
          and(
            eq(routePlans.id, planId),
            eq(routePlans.businessId, businessId),
            eq(routePlans.assignedCourierId, courierId),
          ),
        )
        .get()
    : await db
        .select()
        .from(routePlans)
        .where(
          and(eq(routePlans.businessId, businessId), eq(routePlans.assignedCourierId, courierId)),
        )
        .orderBy(desc(routePlans.assignedAt))
        .get();
  if (!plan) return null;
  const stops = await db
    .select()
    .from(routePlanStops)
    .where(eq(routePlanStops.planId, plan.id))
    .orderBy(asc(routePlanStops.seq))
    .all();
  const from = plan.assignedAt ?? plan.createdAt;
  const trail = await db
    .select({
      lat: courierTrackPoints.lat,
      lng: courierTrackPoints.lng,
      at: courierTrackPoints.at,
      accuracy: courierTrackPoints.accuracy,
    })
    .from(courierTrackPoints)
    .where(and(eq(courierTrackPoints.courierId, courierId), gte(courierTrackPoints.at, from)))
    .orderBy(asc(courierTrackPoints.at))
    .limit(5000)
    .all();
  let traveledDistanceM = 0;
  for (let i = 1; i < trail.length; i += 1)
    traveledDistanceM += haversineM(trail[i - 1] as LatLng, trail[i] as LatLng);
  const startAt = trail[0]?.at ?? null;
  const endAt = trail[trail.length - 1]?.at ?? null;
  return {
    courierId,
    courierName: courier.name,
    planId: plan.id,
    planName: plan.name,
    assignedAt: plan.assignedAt,
    planned: {
      geometry: plan.geometryJson ? JSON.parse(plan.geometryJson) : null,
      distanceM: plan.distanceM,
      durationS: plan.durationS,
      source: plan.source,
      stops: stops.map((stop) => ({
        ...filledParts(stop),
        seq: stop.seq,
        type: stop.type,
        label: stop.label,
        lat: stop.lat,
        lng: stop.lng,
        orderId: stop.orderId,
        eta: stop.eta,
        dueBy: stop.dueBy,
      })),
    },
    trail,
    totals: {
      plannedDistanceM: plan.distanceM ?? 0,
      plannedDurationS: plan.durationS ?? 0,
      traveledDistanceM: Math.round(traveledDistanceM),
      traveledDurationS:
        startAt !== null && endAt !== null ? Math.round((endAt - startAt) / 1000) : 0,
      startAt,
      endAt,
      pointCount: trail.length,
      generatedAt: now,
    },
  };
}
