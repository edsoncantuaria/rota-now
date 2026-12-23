import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import type { LngLat } from '../lib/geo';
import { useLive } from '../lib/live';
import type { Alert, OrdersResponse, PlanDetail, Proposal, Role, SavedPlan } from '../lib/types';
import { COURIER_COLORS, courierSequence, pointsParam, type SequenceStop } from './sequence';

export interface Session {
  signedIn: boolean;
  name: string | null;
  role: Role | null;
}

export interface Unread {
  total: number;
  threads: { courierId: string; orderId: string | null; unread: number }[];
}

export interface CourierRoute {
  courierId: string;
  color: string;
  stops: SequenceStop[];
  coordinates: LngLat[];
}

/** The route a driver was sent last. */
const sentPlan = (plans: readonly SavedPlan[], courierId: string): SavedPlan | undefined =>
  plans
    .filter((p) => p.assignedCourierId === courierId)
    .sort((a, b) => (b.assignedAt ?? 0) - (a.assignedAt ?? 0))[0];

const planRevision = (plan: SavedPlan): string => `${plan.id}:${plan.updatedAt ?? 0}`;

interface Position {
  courierId: string;
  lat: number;
  lng: number;
  at: number;
  speedKmh: number | null;
  heading: number | null;
  battery: number | null;
}

/** The list with one driver where the live channel last put them. */
const moved = (data: OrdersResponse, e: Position): OrdersResponse => {
  const move = <T extends OrdersResponse['couriers'][number]>(c: T): T =>
    c.id === e.courierId
      ? {
          ...c,
          position: {
            lat: e.lat,
            lng: e.lng,
            at: e.at,
            speedKmh: e.speedKmh,
            heading: e.heading,
          },
          lastSeenAt: e.at,
          battery: e.battery ?? c.battery,
        }
      : c;
  return {
    ...data,
    couriers: data.couriers.map(move),
    orders: data.orders.map((o) => (o.courier ? { ...o, courier: move(o.courier) } : o)),
  };
};

/** Everything the Command Center shows, kept current by the dispatch channel. */
export function useOperation() {
  const [data, setData] = useState<OrdersResponse | null>(null);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [plans, setPlans] = useState<SavedPlan[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [planStops, setPlanStops] = useState<Record<string, PlanDetail>>({});
  const [unread, setUnread] = useState<Unread>({ total: 0, threads: [] });
  const [session, setSession] = useState<Session | null>(null);
  const [tick, setTick] = useState(0);
  const [routes, setRoutes] = useState<Record<string, LngLat[]>>({});
  const [failed, setFailed] = useState(false);
  const requested = useRef(new Set<string>());
  const queued = useRef(0);
  /** Positions heard recently, so a slower reload cannot put a driver back where they were. */
  const heard = useRef<(Position & { heardAt: number })[]>([]);

  const viewer = session?.role === 'viewer';

  const refresh = useCallback(async () => {
    const startedAt = performance.now();
    try {
      const [orders, alertList, chat, planList, changes] = await Promise.all([
        api<OrdersResponse>('/api/orders'),
        api<{ alerts: Alert[] }>('/api/alerts'),
        api<Unread>('/api/chat/unread'),
        api<{ plans: SavedPlan[] }>('/api/routes/plans'),
        api<{ proposals: Proposal[] }>('/api/proposals'),
      ]);
      setProposals(changes.proposals);
      setData(heard.current.filter((e) => e.heardAt >= startedAt).reduce(moved, orders));
      setAlerts(alertList.alerts.filter((a) => a.status !== 'resolved'));
      setUnread(chat);
      setPlans(planList.plans);
      setTick((v) => v + 1);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  const refreshSoon = useCallback(() => {
    window.clearTimeout(queued.current);
    queued.current = window.setTimeout(() => void refresh(), 200);
  }, [refresh]);

  useEffect(() => {
    void refresh();
    api<Session>('/api/auth/session').then(setSession, () => setFailed(true));
    const slow = window.setInterval(() => void refresh(), 30_000);
    return () => window.clearInterval(slow);
  }, [refresh]);

  // Late, at-risk and silent-courier exceptions are computed on demand by the server.
  useEffect(() => {
    if (!session || viewer) return;
    const scan = () =>
      api('/api/alerts/scan', { method: 'POST' }).then(refreshSoon, () => undefined);
    void scan();
    const timer = window.setInterval(scan, 60_000);
    return () => window.clearInterval(timer);
  }, [session, viewer, refreshSoon]);

  const live = useLive(
    '/api/live',
    (event) => {
      if (event.type === 'hello') return;
      if (event.type === 'position') {
        const e = event as unknown as Position;
        const now = performance.now();
        heard.current = [
          ...heard.current.filter((old) => now - old.heardAt < 60_000),
          { ...e, heardAt: now },
        ];
        setData((current) => current && moved(current, e));
        return;
      }
      refreshSoon();
    },
    () => void refresh(),
  );

  // Stop order of the routes already sent to couriers; refetched when a sent route changes.
  useEffect(() => {
    for (const courierId of new Set(plans.map((p) => p.assignedCourierId))) {
      const plan = courierId ? sentPlan(plans, courierId) : undefined;
      if (!plan || planStops[planRevision(plan)]) continue;
      api<{ plan: PlanDetail }>(`/api/routes/plans/${plan.id}`).then(
        (res) => setPlanStops((current) => ({ ...current, [planRevision(plan)]: res.plan })),
        () => undefined,
      );
    }
  }, [plans, planStops]);

  const sequences = useMemo(() => {
    if (!data) return [];
    return data.couriers.map((courier, index) => {
      const plan = sentPlan(plans, courier.id);
      const stops = courierSequence(
        courier.id,
        data.orders,
        plan ? (planStops[planRevision(plan)]?.stops ?? []) : [],
      );
      const path = [...(courier.position ? [courier.position] : []), ...stops];
      return {
        courierId: courier.id,
        color: COURIER_COLORS[index % COURIER_COLORS.length]!,
        stops,
        path,
        // Rounded to ~100 m so a moving courier does not request a new street route per fix.
        key: path.map((p) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`).join('|'),
      };
    });
  }, [data, plans, planStops]);

  useEffect(() => {
    for (const item of sequences) {
      if (item.path.length < 2 || requested.current.has(item.key)) continue;
      requested.current.add(item.key);
      api<{ geometry: { coordinates: LngLat[] } }>(
        `/api/routes/route?points=${encodeURIComponent(pointsParam(item.path))}`,
      ).then(
        (res) => setRoutes((current) => ({ ...current, [item.key]: res.geometry.coordinates })),
        () => requested.current.delete(item.key),
      );
    }
  }, [sequences]);

  // The previous geometry stays on screen while the next one is on its way.
  const shown = useRef<Record<string, LngLat[]>>({});
  const courierRoutes = useMemo<CourierRoute[]>(
    () =>
      sequences.map((item) => {
        const coordinates =
          item.path.length < 2 ? [] : (routes[item.key] ?? shown.current[item.courierId] ?? []);
        shown.current[item.courierId] = coordinates;
        return { courierId: item.courierId, color: item.color, stops: item.stops, coordinates };
      }),
    [sequences, routes],
  );

  return {
    data,
    alerts,
    plans,
    proposals,
    unread,
    session,
    viewer,
    tick,
    live,
    failed,
    refresh,
    courierRoutes,
  };
}

export type Operation = ReturnType<typeof useOperation>;
