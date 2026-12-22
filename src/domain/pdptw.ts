import type { RouteSource } from './routing';

export type PdptwStopType = 'start' | 'pickup' | 'dropoff' | 'single' | 'end';

export interface PdptwNode {
  id: string;
  type: PdptwStopType;
  lat: number;
  lng: number;
  label: string;
  pairId?: string;
  orderId?: string;
  readyFrom?: number;
  dueBy?: number;
  serviceMinutes: number;
}

export interface PdptwMatrix {
  source: RouteSource;
  durationsS: number[][];
  distancesM: number[][];
}

export interface SolvedStop extends PdptwNode {
  /** 1-based position in the planned sequence. */
  order: number;
  arrivalAt: number;
  serviceStartAt: number;
  waitMs: number;
  departureAt: number;
  marginMin: number | null;
  feasible: boolean;
  reason: string;
  legDistanceM: number;
  legDurationS: number;
}

export interface PdptwSolution {
  order: number[];
  stops: SolvedStop[];
  totalDistanceM: number;
  totalDurationS: number;
  source: RouteSource;
  feasible: boolean;
  infeasibleReason: string;
  lateMs: number;
}

export interface PdptwOptions {
  departureAt?: number;
}

interface Evaluation {
  order: number[];
  stops: SolvedStop[];
  lateMs: number;
  totalDistanceM: number;
  totalDurationS: number;
}

export const DEFAULT_SERVICE_MINUTES = 3;

export function hasValidPrecedence(nodes: readonly PdptwNode[], order: readonly number[]): boolean {
  const position = new Map<number, number>();
  order.forEach((nodeIndex, seq) => position.set(nodeIndex, seq));
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i] as PdptwNode;
    if (node.type !== 'dropoff') continue;
    const dropSeq = position.get(i);
    if (dropSeq === undefined) continue;
    let pickupIndex = -1;
    for (let j = 0; j < nodes.length; j += 1) {
      const candidate = nodes[j] as PdptwNode;
      if (
        candidate.type === 'pickup' &&
        ((node.pairId !== undefined && candidate.pairId === node.pairId) ||
          (node.pairId === undefined && candidate.id === node.id))
      ) {
        pickupIndex = j;
        break;
      }
    }
    if (pickupIndex === -1) return false;
    const pickupSeq = position.get(pickupIndex);
    if (pickupSeq === undefined || pickupSeq > dropSeq) return false;
  }
  return true;
}

function evaluate(
  nodes: readonly PdptwNode[],
  matrix: PdptwMatrix,
  order: readonly number[],
  departureAt: number,
): Evaluation {
  const stops: SolvedStop[] = [];
  let time = departureAt;
  let previous: number | null = null;
  let totalDistanceM = 0;
  let totalDurationS = 0;
  let lateMs = 0;
  for (let seq = 0; seq < order.length; seq += 1) {
    const index = order[seq] as number;
    const node = nodes[index] as PdptwNode;
    const legDurationS = previous === null ? 0 : (matrix.durationsS[previous]?.[index] ?? 0);
    const legDistanceM = previous === null ? 0 : (matrix.distancesM[previous]?.[index] ?? 0);
    const arrivalAt = Math.round(time + legDurationS * 1000);
    const readyFrom = node.readyFrom ?? departureAt;
    const serviceStartAt = Math.max(arrivalAt, readyFrom);
    const waitMs = Math.max(0, serviceStartAt - arrivalAt);
    const dueBy = node.dueBy;
    let feasible = true;
    let reason = '';
    let marginMin: number | null = null;
    if (dueBy !== undefined) {
      if (serviceStartAt > dueBy) {
        feasible = false;
        const lateMin = Math.ceil((serviceStartAt - dueBy) / 60_000);
        lateMs += serviceStartAt - dueBy;
        marginMin = -lateMin;
        reason = `atraso de ${lateMin} min em relação ao limite`;
      } else {
        marginMin = Math.floor((dueBy - serviceStartAt) / 60_000);
      }
    }
    const departureAtStop = serviceStartAt + node.serviceMinutes * 60_000;
    stops.push({
      ...node,
      order: seq + 1,
      arrivalAt,
      serviceStartAt,
      waitMs,
      departureAt: departureAtStop,
      marginMin,
      feasible,
      reason,
      legDistanceM: Math.round(legDistanceM),
      legDurationS: Math.round(legDurationS),
    });
    totalDistanceM += legDistanceM;
    totalDurationS += legDurationS + node.serviceMinutes * 60;
    time = departureAtStop;
    previous = index;
  }
  return {
    order: [...order],
    stops,
    lateMs,
    totalDistanceM: Math.round(totalDistanceM),
    totalDurationS: Math.round(totalDurationS),
  };
}

const better = (a: Evaluation, b: Evaluation): boolean =>
  a.lateMs < b.lateMs ||
  (a.lateMs === b.lateMs && a.totalDurationS < b.totalDurationS - 1e-6);

/** Indices of the movable stops in a route: everything but a fixed start/end. */
function constraints(nodes: readonly PdptwNode[]) {
  const start = nodes.findIndex((n) => n.type === 'start');
  const end = nodes.findIndex((n) => n.type === 'end');
  const movable: number[] = [];
  for (let i = 0; i < nodes.length; i += 1) {
    if (i !== start && i !== end) movable.push(i);
  }
  return { start, end, movable };
}

function exactSolve(
  nodes: readonly PdptwNode[],
  matrix: PdptwMatrix,
  departureAt: number,
  start: number,
  end: number,
  movable: readonly number[],
): Evaluation | null {
  const m = movable.length;
  if (m > 12) return null;
  const pickupMaskFor = new Map<number, number>();
  for (let p = 0; p < m; p += 1) {
    const node = nodes[movable[p] as number] as PdptwNode;
    if (node.type !== 'pickup') continue;
    for (let d = 0; d < m; d += 1) {
      const drop = nodes[movable[d] as number] as PdptwNode;
      if (
        drop.type === 'dropoff' &&
        ((node.pairId !== undefined && drop.pairId === node.pairId) ||
          (node.pairId === undefined && drop.id === node.id))
      )
        pickupMaskFor.set(d, 1 << p);
    }
  }
  interface State {
    lateMs: number;
    time: number;
    prev: number;
    from: number;
  }
  const states = new Map<number, State>();
  const stateKey = (mask: number, last: number): number => mask * (m + 1) + last;
  const firstCandidate = exactSolveState(
    nodes,
    matrix,
    departureAt,
    start,
    movable,
    pickupMaskFor,
    end,
    states,
    stateKey,
  );
  return firstCandidate;
}

function exactSolveState(
  nodes: readonly PdptwNode[],
  matrix: PdptwMatrix,
  departureAt: number,
  start: number,
  movable: readonly number[],
  pickupMask: Map<number, number>,
  end: number,
  states: Map<number, { lateMs: number; time: number; prev: number; from: number }>,
  stateKey: (mask: number, last: number) => number,
): Evaluation | null {
  // Dynamic programming over (visited mask, last movable position); state 0 = start.
  const m = movable.length;
  const startNode = nodes[start] as PdptwNode;
  const startReady = startNode.readyFrom ?? departureAt;
  const startService = Math.max(departureAt, startReady) + startNode.serviceMinutes * 60_000;
  const startLate =
    startNode.dueBy !== undefined && Math.max(departureAt, startReady) > startNode.dueBy
      ? Math.max(departureAt, startReady) - startNode.dueBy
      : 0;
  const key0 = stateKey(0, m);
  states.set(key0, { lateMs: startLate, time: startService, prev: -1, from: -1 });

  const incoming = (
    fromKey: number,
    nextPos: number,
  ): { lateMs: number; time: number } | null => {
    const state = states.get(fromKey);
    if (!state) return null;
    const nodeIndex = movable[nextPos] as number;
    const node = nodes[nodeIndex] as PdptwNode;
    const prevNodeIndex = state.prev === -1 ? start : (movable[state.prev] as number);
    const travelS = matrix.durationsS[prevNodeIndex]?.[nodeIndex] ?? 0;
    const arrival = state.time + travelS * 1000;
    const readyFrom = node.readyFrom ?? departureAt;
    const serviceStart = Math.max(arrival, readyFrom);
    let lateMs = state.lateMs;
    if (node.dueBy !== undefined && serviceStart > node.dueBy) lateMs += serviceStart - node.dueBy;
    return { lateMs, time: serviceStart + node.serviceMinutes * 60_000 };
  };

  const masks = 1 << m;
  for (let maskNow = 0; maskNow < masks; maskNow += 1) {
    for (let last = 0; last <= m; last += 1) {
      if ((maskNow === 0) !== (last === m)) continue;
      const key = stateKey(maskNow, last);
      if (!states.has(key)) continue;
      for (let nextPos = 0; nextPos < m; nextPos += 1) {
        const bit = 1 << nextPos;
        if (maskNow & bit) continue;
        const required = pickupMask.get(nextPos);
        if (required !== undefined && (maskNow & required) === 0) continue;
        const candidate = incoming(key, nextPos);
        if (!candidate) continue;
        const nextMask = maskNow | bit;
        const nextKey = stateKey(nextMask, nextPos);
        const existing = states.get(nextKey);
        if (
          !existing ||
          candidate.lateMs < existing.lateMs ||
          (candidate.lateMs === existing.lateMs && candidate.time < existing.time - 1e-6)
        ) {
          states.set(nextKey, {
            lateMs: candidate.lateMs,
            time: candidate.time,
            prev: nextPos,
            from: key,
          });
        }
      }
    }
  }
  const full = masks - 1;
  let bestKey = -1;
  let bestState: { lateMs: number; time: number; prev: number; from: number } | null = null;
  for (let last = 0; last < m; last += 1) {
    const key = stateKey(full, last);
    const state = states.get(key);
    if (!state) continue;
    if (
      !bestState ||
      state.lateMs < bestState.lateMs ||
      (state.lateMs === bestState.lateMs && state.time < bestState.time)
    ) {
      bestState = state;
      bestKey = key;
    }
  }
  if (bestState === null || bestKey === -1) return null;
  const picked: number[] = [];
  let walkKey = bestKey;
  while (walkKey !== key0) {
    const state = states.get(walkKey);
    if (!state || state.prev === -1) return null;
    picked.push(movable[state.prev] as number);
    walkKey = state.from;
    if (picked.length > m) return null;
  }
  picked.reverse();
  if (picked.length !== m) return null;
  const order: number[] = [];
  if (start >= 0) order.push(start);
  order.push(...picked);
  if (end >= 0) order.push(end);
  if (!hasValidPrecedence(nodes, order)) return null;
  return evaluate(nodes, matrix, order, departureAt);
}

function heuristicSolve(
  nodes: readonly PdptwNode[],
  matrix: PdptwMatrix,
  departureAt: number,
  start: number,
  end: number,
  movable: readonly number[],
): Evaluation {
  const dropFor = new Map<string, number>();
  for (const idx of movable) {
    const node = nodes[idx] as PdptwNode;
    if (node.type === 'pickup') {
      for (const other of movable) {
        const candidate = nodes[other] as PdptwNode;
        if (
          candidate.type === 'dropoff' &&
          ((node.pairId !== undefined && candidate.pairId === node.pairId) ||
            (node.pairId === undefined && candidate.id === node.id))
        )
          dropFor.set(`${idx}`, other);
      }
    }
  }
  const baseOrder: number[] = [];
  if (start >= 0) baseOrder.push(start);
  if (end >= 0) baseOrder.push(end);
  const evaluateOrder = (order: number[]) => evaluate(nodes, matrix, order, departureAt);
  let current = evaluateOrder(baseOrder);
  const remaining = new Set<number>(movable);
  const insertAt = (order: readonly number[], nodeIndex: number, position: number): number[] => {
    const next = [...order];
    const fixedEnd = end >= 0 ? next.length - 1 : next.length;
    const limit = Math.min(position, fixedEnd);
    next.splice(limit, 0, nodeIndex);
    return next;
  };
  /** Cheapest insertion of a pickup/dropoff pair, allowing interleaving with existing stops. */
  const insertPair = (pickupIdx: number, dropIdx: number, base: Evaluation): Evaluation | null => {
    let best: Evaluation | null = null;
    const len = base.order.length;
    const fixedEnd = end >= 0 ? len - 1 : len;
    for (let i = 1; i <= fixedEnd; i += 1) {
      const withPickup = insertAt(base.order, pickupIdx, i);
      const endIndex = end >= 0 ? withPickup.length - 1 : withPickup.length;
      for (let j = i + 1; j <= endIndex; j += 1) {
        if (pickupIdx === dropIdx) continue;
        const next = [...withPickup];
        next.splice(j, 0, dropIdx);
        if (!hasValidPrecedence(nodes, next)) continue;
        const candidate = evaluateOrder(next);
        if (!best || better(candidate, best)) best = candidate;
      }
    }
    return best;
  };
  const insertSingle = (idx: number, base: Evaluation): Evaluation | null => {
    let best: Evaluation | null = null;
    const len = base.order.length;
    const fixedEnd = end >= 0 ? len - 1 : len;
    for (let i = 1; i <= fixedEnd; i += 1) {
      const next = insertAt(base.order, idx, i);
      const candidate = evaluateOrder(next);
      if (!best || better(candidate, best)) best = candidate;
    }
    return best;
  };
  const pairs: number[] = [];
  const singles: number[] = [];
  for (const idx of movable) {
    const node = nodes[idx] as PdptwNode;
    if (node.type === 'pickup') {
      const drop = dropFor.get(`${idx}`);
      if (drop !== undefined && remaining.has(drop)) {
        pairs.push(idx);
        remaining.delete(drop);
      }
    } else if (node.type === 'dropoff') {
      continue;
    } else {
      singles.push(idx);
    }
    remaining.delete(idx);
  }
  const pending = [...pairs.map((p) => ({ pickup: p, drop: dropFor.get(`${p}`) as number })), ...singles.map((s) => ({ single: s }))];
  while (pending.length > 0) {
    let chosenIndex = 0;
    let chosenEvaluation: Evaluation | null = null;
    for (let i = 0; i < pending.length; i += 1) {
      const item = pending[i] as { pickup?: number; drop?: number; single?: number };
      const trial =
        item.single !== undefined
          ? insertSingle(item.single, current)
          : insertPair(item.pickup as number, item.drop as number, current);
      if (trial && (!chosenEvaluation || better(trial, chosenEvaluation))) {
        chosenEvaluation = trial;
        chosenIndex = i;
      }
    }
    pending.splice(chosenIndex, 1);
    if (chosenEvaluation) current = chosenEvaluation;
  }
  let improved = true;
  let guard = 0;
  while (improved && guard < 80) {
    improved = false;
    guard += 1;
    const order = current.order;
    const seqStart = start >= 0 ? 1 : 0;
    const seqEnd = end >= 0 ? order.length - 1 : order.length;
    // Relocate any single stop, respecting precedence and windows.
    for (let i = seqStart; i < seqEnd; i += 1) {
      for (let j = seqStart; j < seqEnd; j += 1) {
        if (i === j) continue;
        const next = [...order];
        const [moved] = next.splice(i, 1);
        if (moved === undefined) continue;
        next.splice(j, 0, moved);
        if (!hasValidPrecedence(nodes, next)) continue;
        const candidate = evaluateOrder(next);
        if (better(candidate, current)) {
          current = candidate;
          improved = true;
          break;
        }
      }
      if (improved) break;
    }
    if (improved) continue;
    // 2-opt: subsection reversal of movable stops.
    for (let i = seqStart; i < seqEnd - 1; i += 1) {
      for (let j = i + 1; j < seqEnd; j += 1) {
        const next = [...order];
        const segment = next.slice(i, j + 1).reverse();
        next.splice(i, segment.length, ...segment);
        if (!hasValidPrecedence(nodes, next)) continue;
        const candidate = evaluateOrder(next);
        if (better(candidate, current)) {
          current = candidate;
          improved = true;
          break;
        }
      }
      if (improved) break;
    }
    if (improved) continue;
    // Or-opt: move blocks of 2 or 3 consecutive stops.
    for (const blockSize of [2, 3]) {
      if (blockSize >= seqEnd - seqStart) continue;
      for (let i = seqStart; i + blockSize <= seqEnd; i += 1) {
        const block = order.slice(i, i + blockSize);
        const rest = [...order.slice(0, i), ...order.slice(i + blockSize)];
        const restSeqEnd = end >= 0 ? rest.length - 1 : rest.length;
        for (let j = seqStart; j <= restSeqEnd; j += 1) {
          const next = [...rest.slice(0, j), ...block, ...rest.slice(j)];
          if (!hasValidPrecedence(nodes, next)) continue;
          const candidate = evaluateOrder(next);
          if (better(candidate, current)) {
            current = candidate;
            improved = true;
            break;
          }
        }
        if (improved) break;
      }
      if (improved) break;
    }
  }
  return current;
}

function toSolution(chosen: Evaluation, source: PdptwMatrix['source']): PdptwSolution {
  const infeasibleStops = chosen.stops.filter((s) => !s.feasible);
  return {
    order: chosen.order,
    stops: chosen.stops,
    totalDistanceM: chosen.totalDistanceM,
    totalDurationS: chosen.totalDurationS,
    source,
    feasible: infeasibleStops.length === 0,
    infeasibleReason: infeasibleStops.map((s) => `${s.label || s.type}: ${s.reason}`).join('; '),
    lateMs: chosen.lateMs,
  };
}

/** PDP(tw) solver: exact for small instances, greedy cheapest insertion + local search otherwise. */
export function solvePdptw(
  nodes: readonly PdptwNode[],
  matrix: PdptwMatrix,
  options: PdptwOptions = {},
): PdptwSolution {
  const departureAt = options.departureAt ?? 0;
  const { start, end, movable } = constraints(nodes);
  if (nodes.length === 0 || start < 0) {
    throw new Error('pdptw requires a start node');
  }
  const exact = exactSolve(nodes, matrix, departureAt, start, end, movable);
  const heuristic = heuristicSolve(nodes, matrix, departureAt, start, end, movable);
  const chosen = exact && better(exact, heuristic) ? exact : heuristic;
  return toSolution(chosen, matrix.source);
}

/** Evaluates an externally supplied sequence (for example a VROOM answer) with all constraints. */
export function evaluatePdptwOrder(
  nodes: readonly PdptwNode[],
  matrix: PdptwMatrix,
  order: readonly number[],
  options: PdptwOptions = {},
): PdptwSolution | null {
  if (order.length !== nodes.length || new Set(order).size !== nodes.length) return null;
  if (!hasValidPrecedence(nodes, order)) return null;
  const departureAt = options.departureAt ?? 0;
  return toSolution(evaluate(nodes, matrix, order, departureAt), matrix.source);
}

/** Builder helper that fills the default service time of 3 minutes for customer stops. */
export function pdptwNode(
  input: Omit<PdptwNode, 'label' | 'serviceMinutes'> & {
    label?: string;
    serviceMinutes?: number;
  },
): PdptwNode {
  const isEndpoint = input.type === 'start' || input.type === 'end';
  return {
    ...input,
    label: input.label ?? '',
    serviceMinutes: input.serviceMinutes ?? (isEndpoint ? 0 : DEFAULT_SERVICE_MINUTES),
  };
}
