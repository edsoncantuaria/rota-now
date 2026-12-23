/* Vehicle capacity against the loads on board. Everything is optional: nothing declared, no limit. */

export const MAX_WEIGHT_KG = 100_000;
export const MAX_VOLUME_M3 = 1_000;

export interface Measured {
  weightKg: number | null;
  volumeM3: number | null;
}

export interface Capacity {
  capacityKg: number | null;
  capacityM3: number | null;
}

/** Sum of what is declared; a load without a figure adds nothing. */
export interface Cargo {
  weightKg: number;
  volumeM3: number;
}

/** How far over each limit; zero where it fits or no limit was declared. */
export type Excess = Cargo;

const round = (value: number): number => Math.round(value * 1000) / 1000;

export function totalCargo(loads: readonly Measured[]): Cargo {
  return {
    weightKg: round(loads.reduce((sum, l) => sum + (l.weightKg ?? 0), 0)),
    volumeM3: round(loads.reduce((sum, l) => sum + (l.volumeM3 ?? 0), 0)),
  };
}

export function excessOf(cargo: Cargo, capacity: Capacity): Excess | null {
  const over = (value: number, limit: number | null) =>
    limit === null ? 0 : Math.max(0, round(value - limit));
  const excess = {
    weightKg: over(cargo.weightKg, capacity.capacityKg),
    volumeM3: over(cargo.volumeM3, capacity.capacityM3),
  };
  return excess.weightKg > 0 || excess.volumeM3 > 0 ? excess : null;
}
