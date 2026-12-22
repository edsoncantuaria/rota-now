import { describe, expect, it } from 'vitest';
import { haversineM } from '../../src/domain/geo';
import {
  pdptwNode,
  solvePdptw,
  type PdptwMatrix,
  type PdptwNode,
} from '../../src/domain/pdptw';
import { matrixPoints, routePoints } from '../../src/domain/routing';

const lineMatrix = (positions: number[]): PdptwMatrix => ({
  source: 'osrm',
  durationsS: positions.map((a) => positions.map((b) => Math.abs(a - b))),
  distancesM: positions.map((a) => positions.map((b) => Math.abs(a - b))),
});

const nodeAt = (
  id: string,
  type: PdptwNode['type'],
  pos: number,
  extra: Partial<PdptwNode> = {},
): PdptwNode =>
  pdptwNode({
    id,
    type,
    lat: pos,
    lng: 0,
    serviceMinutes: type === 'start' || type === 'end' ? 0 : 0,
    ...extra,
  });

describe('PDPTW solver', () => {
  it('starts and ends at A for a round trip', () => {
    const nodes = [
      nodeAt('start', 'start', 0),
      nodeAt('pa', 'pickup', 5, { pairId: 'a' }),
      nodeAt('da', 'dropoff', 7, { pairId: 'a' }),
      nodeAt('pb', 'pickup', 9, { pairId: 'b' }),
      nodeAt('db', 'dropoff', 11, { pairId: 'b' }),
      nodeAt('end', 'end', 0),
    ];
    const solution = solvePdptw(nodes, lineMatrix([0, 5, 7, 9, 11, 0]), { departureAt: 0 });
    expect(solution.order[0]).toBe(0);
    expect(solution.order[solution.order.length - 1]).toBe(5);
    expect(solution.stops[0]?.type).toBe('start');
    expect(solution.stops[solution.stops.length - 1]?.type).toBe('end');
    expect(solution.totalDistanceM).toBeGreaterThan(0);
    expect(solution.stops.map((s) => s.id).sort()).toEqual(['da', 'db', 'end', 'pa', 'pb', 'start']);
  });

  it('ends at B when an open-ended route is requested', () => {
    const nodes = [
      nodeAt('start', 'start', 0),
      nodeAt('pa', 'pickup', 5, { pairId: 'a' }),
      nodeAt('da', 'dropoff', 7, { pairId: 'a' }),
      nodeAt('end', 'end', 20),
    ];
    const solution = solvePdptw(nodes, lineMatrix([0, 5, 7, 20]), { departureAt: 0 });
    expect(solution.order).toEqual([0, 1, 2, 3]);
    expect(solution.stops.at(-1)).toMatchObject({ type: 'end', lat: 20 });
  });

  it('interleaves picks A -> pick B -> drop B -> drop A when that is shorter', () => {
    const nodes = [
      nodeAt('start', 'start', 0),
      nodeAt('pa', 'pickup', 10, { pairId: 'a' }),
      nodeAt('da', 'dropoff', 13, { pairId: 'a' }),
      nodeAt('pb', 'pickup', 11, { pairId: 'b' }),
      nodeAt('db', 'dropoff', 12, { pairId: 'b' }),
      nodeAt('end', 'end', 14),
    ];
    const solution = solvePdptw(nodes, lineMatrix([0, 10, 13, 11, 12, 14]), {
      departureAt: 0,
    });
    const sequence = solution.stops.map((s) => `${s.type}:${s.pairId ?? ''}`);
    expect(sequence).toEqual([
      'start:',
      'pickup:a',
      'pickup:b',
      'dropoff:b',
      'dropoff:a',
      'end:',
    ]);
    expect(solution.totalDistanceM).toBe(14);
  });

  it('never delivers before collecting, across several pairs', () => {
    for (let seed = 1; seed <= 6; seed += 1) {
      const pairs = 4;
      const positions = [0];
      for (let i = 0; i < pairs * 2; i += 1) {
        positions.push(((seed * 37 + i * 53 + (i % 3) * 17) % 90) + 1);
      }
      positions.push(0);
      const nodes: PdptwNode[] = [nodeAt('start', 'start', 0)];
      for (let i = 0; i < pairs; i += 1) {
        nodes.push(nodeAt(`p${i}`, 'pickup', positions[1 + i * 2] as number, { pairId: `p${i}` }));
        nodes.push(
          nodeAt(`d${i}`, 'dropoff', positions[2 + i * 2] as number, { pairId: `p${i}` }),
        );
      }
      nodes.push(nodeAt('end', 'end', 0));
      const solution = solvePdptw(nodes, lineMatrix(positions), { departureAt: 0 });
      expect(solution.order).toHaveLength(nodes.length);
      expect(new Set(solution.order).size).toBe(nodes.length);
      const seqOf = (id: string) => solution.stops.findIndex((s) => s.id === id);
      for (let i = 0; i < pairs; i += 1) {
        expect(seqOf(`p${i}`)).toBeGreaterThanOrEqual(0);
        expect(seqOf(`d${i}`)).toBeGreaterThan(seqOf(`p${i}`));
      }
      expect(solution.order[0]).toBe(0);
      expect(solution.order.at(-1)).toBe(nodes.length - 1);
    }
  });

  it('accepts standalone pickup-only or dropoff-only stops', () => {
    const nodes = [
      nodeAt('start', 'start', 0),
      nodeAt('pa', 'pickup', 3, { pairId: 'a' }),
      nodeAt('s1', 'single', 5, { label: 'Coleta avulsa' }),
      nodeAt('da', 'dropoff', 8, { pairId: 'a' }),
      nodeAt('s2', 'single', 9, { label: 'Entrega avulsa' }),
      nodeAt('end', 'end', 10),
    ];
    const solution = solvePdptw(nodes, lineMatrix([0, 3, 5, 8, 9, 10]), {
      departureAt: 0,
    });
    expect(solution.stops.filter((s) => s.type === 'single')).toHaveLength(2);
    expect(solution.stops.findIndex((s) => s.id === 'da')).toBeGreaterThan(
      solution.stops.findIndex((s) => s.id === 'pa'),
    );
    expect(solution.feasible).toBe(true);
  });

  it('computes waiting, margins and infeasible windows with an objective reason', () => {
    const departureAt = 1_700_000_000_000;
    const minute = 60_000;
    const nodes = [
      pdptwNode({ id: 'start', type: 'start', lat: 0, lng: 0, serviceMinutes: 0 }),
      pdptwNode({
        id: 'pa',
        type: 'pickup',
        lat: 1,
        lng: 0,
        pairId: 'a',
        readyFrom: departureAt + 10 * minute,
        dueBy: departureAt + 20 * minute,
        serviceMinutes: 3,
      }),
      pdptwNode({
        id: 'da',
        type: 'dropoff',
        lat: 2,
        lng: 0,
        pairId: 'a',
        dueBy: departureAt + 15 * minute,
        serviceMinutes: 3,
      }),
      pdptwNode({ id: 'end', type: 'end', lat: 3, lng: 0, serviceMinutes: 0 }),
    ];
    const matrix: PdptwMatrix = {
      source: 'osrm',
      durationsS: [
        [0, 300, 600, 900],
        [300, 0, 300, 600],
        [600, 300, 0, 300],
        [900, 600, 300, 0],
      ],
      distancesM: [
        [0, 300, 600, 900],
        [300, 0, 300, 600],
        [600, 300, 0, 300],
        [900, 600, 300, 0],
      ],
    };
    const solution = solvePdptw(nodes, matrix, { departureAt });
    const pickup = solution.stops.find((s) => s.id === 'pa');
    const dropoff = solution.stops.find((s) => s.id === 'da');
    expect(pickup).toMatchObject({
      arrivalAt: departureAt + 5 * minute,
      serviceStartAt: departureAt + 10 * minute,
      waitMs: 5 * minute,
      feasible: true,
    });
    expect(pickup?.marginMin).toBe(10);
    expect(dropoff).toMatchObject({
      arrivalAt: departureAt + 18 * minute,
      feasible: false,
      marginMin: -3,
    });
    expect(dropoff?.reason).toBe('atraso de 3 min em relação ao limite');
    expect(solution.feasible).toBe(false);
    expect(solution.infeasibleReason).toContain('atraso de 3 min em relação ao limite');

    const feasibleNodes = nodes.map((node) =>
      node.id === 'da' ? { ...node, dueBy: departureAt + 30 * minute } : node,
    );
    const feasible = solvePdptw(feasibleNodes, matrix, { departureAt });
    const feasibleDrop = feasible.stops.find((s) => s.id === 'da');
    expect(feasible.feasible).toBe(true);
    expect(feasibleDrop?.feasible).toBe(true);
    expect(feasibleDrop?.marginMin).toBe(12);
  });

  it('falls back to geodesic route and matrix when OSRM is unreachable', async () => {
    const a = { lat: -22.9068, lng: -43.1729 };
    const b = { lat: -22.911, lng: -43.1801 };
    const dead = 'http://127.0.0.1:1';
    const route = await routePoints(dead, [a, b], { vehicle: 'bike' });
    expect(route.source).toBe('geodesic');
    expect(route.geometry).toEqual({
      type: 'LineString',
      coordinates: [
        [a.lng, a.lat],
        [b.lng, b.lat],
      ],
    });
    expect(route.distanceM).toBe(Math.round(haversineM(a, b)));
    expect(route.durationS).toBe(Math.round(haversineM(a, b) / (250 / 60)));
    const matrix = await matrixPoints(dead, [a, b], { vehicle: 'moto' });
    expect(matrix.source).toBe('geodesic');
    expect(matrix.durationsS).toHaveLength(2);
    expect(matrix.durationsS[0]?.[1]).toBe(Math.round(haversineM(a, b) / (467 / 60)));
    expect(matrix.distancesM[0]?.[1]).toBe(Math.round(haversineM(a, b)));
  });
});
