import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptProposal,
  call,
  createTestApp,
  newCourier,
  signUp,
  type TestApp,
} from '../helpers/app';
import { createOsrmDouble } from '../helpers/osrm-double';

const START = { lat: -22.9068, lng: -43.1729 };
const PAIR_A = {
  pickup: { lat: -22.905, lng: -43.1755, label: 'Coleta A' },
  dropoff: { lat: -22.911, lng: -43.1801, label: 'Entrega A' },
};
const PAIR_B = {
  pickup: { lat: -22.91, lng: -43.176, label: 'Coleta B' },
  dropoff: { lat: -22.913, lng: -43.179, label: 'Entrega B' },
};

describe('routing, optimization and PDPTW plan', () => {
  let t: TestApp;
  let osrm: ReturnType<typeof createOsrmDouble>;
  let baseUrl: string;

  beforeAll(async () => {
    osrm = createOsrmDouble();
    const port = await osrm.listen();
    baseUrl = `http://127.0.0.1:${port}`;
    t = await createTestApp({ OSRM_BASE_URL: baseUrl });
  });
  afterAll(async () => {
    await t.dispose();
    await osrm.close();
  });

  it('returns street geometry and turn-by-turn steps for the panel and the app', async () => {
    const account = await signUp(t);
    const before = osrm.requests.length;
    const panel = await call(
      t,
      'GET',
      `/api/routes/route?from=${START.lat},${START.lng}&to=-22.911,-43.1801&vehicle=moto`,
      { cookie: account.cookie },
    );
    expect(panel.status).toBe(200);
    const route = panel.json as unknown as {
      source: string;
      geometry: { type: string; coordinates: number[][] };
      steps: { name: string; maneuver: string; distanceM: number }[];
      distanceM: number;
      durationS: number;
    };
    expect(route.source).toBe('osrm');
    expect(route.geometry.type).toBe('LineString');
    expect(route.geometry.coordinates.length).toBeGreaterThanOrEqual(2);
    expect(route.steps.length).toBeGreaterThan(0);
    expect(route.steps[0]?.name).toBe('Rua do Ouvidor');
    expect(route.steps[0]?.maneuver).toBe('depart');
    expect(route.distanceM).toBeGreaterThan(0);
    expect(route.durationS).toBeGreaterThan(0);
    expect(osrm.requests.length).toBeGreaterThan(before);

    const courier = await newCourier(t, account, 'Iago Freitas');
    const preview = await call(
      t,
      'GET',
      `/api/courier/route/preview?points=${START.lat},${START.lng};-22.911,-43.1801`,
      { token: courier.token },
    );
    expect(preview.status).toBe(200);
    expect(preview.json).toMatchObject({ source: 'osrm', geometry: { type: 'LineString' } });
    expect(
      (await call(t, 'GET', '/api/routes/route?from=bad&to=x', { cookie: account.cookie })).status,
    ).toBe(400);
  });

  it('optimizes multiple stops over the OSRM matrix', async () => {
    const account = await signUp(t);
    const res = await call(t, 'POST', '/api/routes/optimize', {
      cookie: account.cookie,
      body: {
        start: { ...START, label: 'Centro' },
        stops: [
          { id: 'a', lat: -22.911, lng: -43.1801, label: 'Catete' },
          { id: 'b', lat: -22.9035, lng: -43.172, label: 'Praça XV' },
          { id: 'c', lat: -22.9134, lng: -43.1805, label: 'Lapa' },
        ],
      },
    });
    expect(res.status).toBe(200);
    const result = res.json as unknown as {
      source: string;
      geometrySource: string;
      stops: { order: number; id: string; eta: number }[];
      geometry: { type: string; coordinates: number[][] };
      distanceM: number;
      durationS: number;
    };
    expect(result.source).toBe('osrm');
    expect(result.geometrySource).toBe('osrm');
    expect(result.stops.map((s) => s.id).sort()).toEqual(['a', 'b', 'c']);
    expect(result.stops[0]?.id).toBe('b');
    expect(result.stops.map((s) => s.order)).toEqual([1, 2, 3]);
    expect(result.geometry.type).toBe('LineString');
    expect(result.distanceM).toBeGreaterThan(0);
    expect(result.durationS).toBeGreaterThan(0);
  });

  it('plans pickup/dropoff pairs with precedence, road geometry and A->B end', async () => {
    const account = await signUp(t);
    const departureAt = Date.UTC(2026, 11, 22, 12, 0, 0);
    const res = await call(t, 'POST', '/api/routes/plan', {
      cookie: account.cookie,
      body: {
        start: START,
        returnToStart: true,
        departureAt,
        items: [
          { id: 'a', ...PAIR_A },
          { id: 'b', ...PAIR_B },
        ],
        singles: [{ lat: -22.908, lng: -43.177, label: 'Coleta avulsa', type: 'pickup' }],
      },
    });
    expect(res.status).toBe(200);
    const plan = res.json as unknown as {
      source: string;
      geometrySource: string;
      geometry: { type: string; coordinates: number[][] };
      stops: {
        order: number;
        type: string;
        id: string;
        pairId?: string;
        eta: number;
        serviceStart: number;
        waitMs: number;
        feasible: boolean;
        legGeometry: { type: string } | null;
      }[];
      legs: { geometry: { type: string }; source: string }[];
      distanceM: number;
      durationS: number;
      feasible: boolean;
    };
    expect(plan.source).toBe('osrm');
    expect(plan.geometrySource).toBe('osrm');
    expect(plan.geometry.type).toBe('LineString');
    expect(plan.geometry.coordinates.length).toBeGreaterThan(2);
    expect(plan.stops[0]?.type).toBe('start');
    expect(plan.stops.at(-1)?.type).toBe('end');
    const pickups = plan.stops.filter((s) => s.type === 'pickup');
    const dropoffs = plan.stops.filter((s) => s.type === 'dropoff');
    expect(pickups).toHaveLength(2);
    expect(dropoffs).toHaveLength(2);
    for (const drop of dropoffs) {
      const pickup = pickups.find((p) => p.pairId === drop.pairId);
      expect(pickup).toBeTruthy();
      expect(drop.order).toBeGreaterThan(pickup?.order ?? 0);
    }
    expect(plan.stops.filter((s) => s.type === 'single')).toHaveLength(1);
    expect(plan.stops.slice(1).every((s) => s.legGeometry?.type === 'LineString')).toBe(true);
    expect(plan.legs.length).toBe(plan.stops.length - 1);
    expect(plan.legs.every((leg) => leg.source === 'osrm')).toBe(true);
    expect(plan.distanceM).toBeGreaterThan(0);
    expect(plan.durationS).toBeGreaterThan(0);
    expect(plan.stops[1]?.eta).toBeGreaterThanOrEqual(departureAt);

    const open = await call(t, 'POST', '/api/routes/plan', {
      cookie: account.cookie,
      body: {
        start: START,
        end: { lat: -22.9134, lng: -43.1805, label: 'Lapa' },
        departureAt,
        items: [{ id: 'a', ...PAIR_A }],
      },
    });
    expect(open.status).toBe(200);
    const openPlan = open.json as unknown as {
      stops: { type: string; lat: number; lng: number }[];
    };
    const end = openPlan.stops.at(-1);
    expect(end).toMatchObject({ type: 'end', lat: -22.9134, lng: -43.1805 });
  });

  it('saves plans, flags infeasible windows, assigns to the courier and acknowledges', async () => {
    const account = await signUp(t);
    const courier = await newCourier(t, account, 'Júlia Barros');
    const departureAt = Date.UTC(2026, 11, 22, 12, 0, 0);
    const infeasible = await call(t, 'POST', '/api/routes/plans', {
      cookie: account.cookie,
      body: {
        name: 'Janela impossível',
        start: START,
        returnToStart: true,
        departureAt,
        items: [
          {
            id: 'x',
            pickup: {
              ...PAIR_A.pickup,
              readyFrom: departureAt + 10 * 60_000,
              dueBy: departureAt + 20 * 60_000,
              serviceMinutes: 3,
            },
            dropoff: {
              ...PAIR_A.dropoff,
              dueBy: departureAt + 11 * 60_000,
              serviceMinutes: 3,
            },
          },
        ],
      },
    });
    expect(infeasible.status).toBe(201);
    const infeasiblePlan = infeasible.json as unknown as {
      id: string;
      plan: {
        feasible: boolean;
        stops: { type: string; feasible: boolean; reason: string; waitMs: number }[];
      };
    };
    expect(infeasiblePlan.plan.feasible).toBe(false);
    expect(
      infeasiblePlan.plan.stops.some((s) => !s.feasible && s.reason.includes('atraso de')),
    ).toBe(true);
    expect(infeasiblePlan.plan.stops.find((s) => s.type === 'pickup' && s.waitMs > 0)).toBeTruthy();
    const alerts = await call(t, 'GET', '/api/alerts?type=infeasible_window', {
      cookie: account.cookie,
    });
    const windowAlert = (
      alerts.json as { alerts: { data: { planId?: string }; type: string }[] }
    ).alerts.find((a) => a.data.planId === infeasiblePlan.id);
    expect(windowAlert).toBeTruthy();

    const saved = await call(t, 'POST', '/api/routes/plans', {
      cookie: account.cookie,
      body: {
        name: 'Plano Centro',
        start: START,
        returnToStart: true,
        departureAt,
        items: [{ id: 'a', ...PAIR_A }],
      },
    });
    expect(saved.status).toBe(201);
    const planId = (saved.json as { id: string }).id;
    const list = await call(t, 'GET', '/api/routes/plans', { cookie: account.cookie });
    expect(
      (list.json as { plans: { id: string; assignedCourierId: string | null }[] }).plans.some(
        (p) => p.id === planId,
      ),
    ).toBe(true);
    const open = await call(t, 'GET', `/api/routes/plans/${planId}`, { cookie: account.cookie });
    const opened = (open.json as { plan: { stops: unknown[]; geometry: { type: string } } }).plan;
    expect(opened.stops.length).toBeGreaterThanOrEqual(4);
    expect(opened.geometry.type).toBe('LineString');

    const assigned = await call(t, 'POST', `/api/routes/plans/${planId}/assign`, {
      cookie: account.cookie,
      body: { courierId: courier.id },
    });
    expect(assigned.status).toBe(200);
    expect(assigned.json).toMatchObject({
      ok: true,
      plan: { assignedCourierId: courier.id, status: 'assigned' },
    });
    const push = t.events.find((e) => e.event.type === 'assignment' && e.event.planId === planId);
    expect(push).toBeTruthy();
    expect(push?.event._target).toMatchObject({ channels: ['courier'], courierId: courier.id });
    expect(Array.isArray(push?.event.stops)).toBe(true);

    const courierPlan = await call(t, 'GET', '/api/courier/route', { token: courier.token });
    expect(courierPlan.json).toMatchObject({ plan: { id: planId, status: 'assigned' } });
    const acked = await call(t, 'POST', '/api/courier/route/ack', {
      token: courier.token,
      body: { planId },
    });
    expect(acked.status).toBe(200);
    const reopened = await call(t, 'GET', `/api/routes/plans/${planId}`, {
      cookie: account.cookie,
    });
    const ackPlan = (reopened.json as { plan: { acknowledgedAt: number | null; status: string } })
      .plan;
    expect(ackPlan.status).toBe('acknowledged');
    expect(ackPlan.acknowledgedAt).toBeGreaterThan(0);
    expect(t.events.some((e) => e.event.type === 'route_ack' && e.event.planId === planId)).toBe(
      true,
    );

    const movable = opened.stops as { id: string; type: string }[];
    const ids = movable.filter((s) => s.type !== 'start' && s.type !== 'end').map((s) => s.id);
    const reordered = await call(t, 'POST', `/api/routes/plans/${planId}/reorder`, {
      cookie: account.cookie,
      body: { stopIds: [...ids].reverse() },
    });
    // The driver has accepted the route, so a new order of stops waits for their answer.
    expect(reordered.status).toBe(202);
    expect((await acceptProposal(t, courier)).status).toBe(200);
    expect(
      t.events.some((e) => e.event.type === 'route_reordered' && e.event.planId === planId),
    ).toBe(true);

    const now = Date.now();
    const firstPoint = { id: crypto.randomUUID(), lat: -22.906, lng: -43.174, at: now };
    const secondPoint = { id: crypto.randomUUID(), lat: -22.908, lng: -43.176, at: now + 1000 };
    const pos = await call(t, 'POST', '/api/courier/positions', {
      token: courier.token,
      body: { points: [firstPoint, secondPoint] },
    });
    expect(pos.status).toBe(200);
    const replay = await call(t, 'GET', `/api/couriers/${courier.id}/replay?planId=${planId}`, {
      cookie: account.cookie,
    });
    expect(replay.status).toBe(200);
    const data = replay.json as unknown as {
      planned: { geometry: { type: string }; stops: unknown[]; distanceM: number };
      trail: { lat: number; lng: number; at: number }[];
      totals: { traveledDistanceM: number; pointCount: number };
    };
    expect(data.planned.geometry.type).toBe('LineString');
    expect(data.planned.stops.length).toBeGreaterThanOrEqual(4);
    expect(data.trail.length).toBeGreaterThanOrEqual(2);
    expect(data.trail[0]?.at).toBeLessThanOrEqual(data.trail.at(-1)?.at ?? 0);
    expect(data.totals.pointCount).toBeGreaterThanOrEqual(2);
    expect(data.totals.traveledDistanceM).toBeGreaterThan(0);
  });

  it('falls back to geodesic when the configured OSRM is unreachable', async () => {
    const down = await createTestApp({ OSRM_BASE_URL: 'http://127.0.0.1:1' });
    try {
      const account = await signUp(down);
      const res = await call(
        down,
        'GET',
        `/api/routes/route?from=${START.lat},${START.lng}&to=-22.911,-43.1801`,
        { cookie: account.cookie },
      );
      expect(res.status).toBe(200);
      expect(res.json).toMatchObject({ source: 'geodesic', geometry: { type: 'LineString' } });
    } finally {
      await down.dispose();
    }
  });

  it('plans a route and validates geocode for the courier device token', async () => {
    const account = await signUp(t);
    const courier = await newCourier(t, account, 'Planner Courier');
    const res = await call(t, 'POST', '/api/courier/route/plan', {
      token: courier.token,
      body: {
        start: { ...START, label: 'Início' },
        items: [{ id: 'p1', pickup: PAIR_A.pickup, dropoff: PAIR_A.dropoff }],
        singles: [{ type: 'dropoff', lat: -22.9035, lng: -43.172, label: 'Praça XV' }],
        departureAt: Date.now(),
        vehicle: 'moto',
      },
    });
    expect(res.status).toBe(200);
    const plan = res.json as unknown as {
      source: string;
      geometrySource: string;
      stops: { type: string }[];
      geometry: { type: string };
    };
    expect(plan.source).toBe('osrm');
    expect(plan.geometrySource).toBe('osrm');
    expect(plan.stops.length).toBe(5);
    expect(plan.geometry.type).toBe('LineString');

    const empty = await call(t, 'POST', '/api/courier/route/plan', {
      token: courier.token,
      body: { start: START, items: [], singles: [] },
    });
    expect(empty.status).toBe(400);
    expect(
      (
        await call(t, 'GET', '/api/courier/geocode?q=ab', {
          token: courier.token,
        })
      ).status,
    ).toBe(400);
    expect((await call(t, 'GET', '/api/courier/geocode?q=ab')).status).toBe(401);
  });
});
