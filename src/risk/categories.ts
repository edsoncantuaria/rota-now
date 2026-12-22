/* Detour reasons with their stable ids (the courier app sends these) and event defaults. */

export const DETOUR_REASONS = {
  traffic: ['congestion', 'accident', 'roadwork_closure', 'flooding'],
  danger: ['barricade', 'shooting_police', 'robbery_risk', 'isolated_unlit'],
  restricted: ['height_weight_limit', 'narrow_dead_end', 'gate_hours', 'private_area'],
  other: ['free_note'],
} as const;

export type DetourCategory = keyof typeof DETOUR_REASONS;
export const DETOUR_CATEGORIES = Object.keys(DETOUR_REASONS) as DetourCategory[];

export const isReasonOf = (category: DetourCategory, reason: string): boolean =>
  (DETOUR_REASONS[category] as readonly string[]).includes(reason);

export interface EventDefaults {
  radiusM: number;
  ttlHours: number;
  severity: number;
}

/** Reasons that open a live risk event. The others only inform dispatch. */
export const EVENT_DEFAULTS: Record<string, EventDefaults> = {
  barricade: { radiusM: 120, ttlHours: 6, severity: 0.9 },
  shooting_police: { radiusM: 400, ttlHours: 4, severity: 0.95 },
  robbery_risk: { radiusM: 250, ttlHours: 3, severity: 0.7 },
  isolated_unlit: { radiusM: 150, ttlHours: 6, severity: 0.4 },
  flooding: { radiusM: 200, ttlHours: 4, severity: 0.7 },
  accident: { radiusM: 150, ttlHours: 2, severity: 0.4 },
  roadwork_closure: { radiusM: 120, ttlHours: 6, severity: 0.6 },
};

/** A single unconfirmed report never counts for more than this. */
export const UNCONFIRMED_SEVERITY_CAP = 0.8;
/** Distinct drivers reporting the same thing in the same place confirm it. */
export const CONFIRMING_DRIVERS = 2;
