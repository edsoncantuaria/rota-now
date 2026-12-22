/* Detours reported from the courier app become business-scoped live events. */
import { CONFIRMING_DRIVERS, EVENT_DEFAULTS, UNCONFIRMED_SEVERITY_CAP } from '../categories';
import type { RiskEventInput } from '../types';
import type { RiskDataProvider } from './provider';

export interface DetourReport {
  courierId: string;
  clientId: string;
  category: string;
  reason: string;
  lat: number;
  lng: number;
  at: number;
}

/** The event a report opens, or null for reasons that only inform dispatch. */
export function detourEvent(report: DetourReport, distinctDrivers: number): RiskEventInput | null {
  const defaults = EVENT_DEFAULTS[report.reason];
  if (!defaults) return null;
  const confirmed = distinctDrivers >= CONFIRMING_DRIVERS;
  return {
    externalRef: `${report.courierId}:${report.clientId}`,
    category: report.reason,
    severity: confirmed ? defaults.severity : Math.min(defaults.severity, UNCONFIRMED_SEVERITY_CAP),
    lat: report.lat,
    lng: report.lng,
    radiusM: defaults.radiusM,
    occurredAt: report.at,
    expiresAt: report.at + defaults.ttlHours * 3_600_000,
    confirmed,
    payload: { category: report.category },
  };
}

export const driverDetour: RiskDataProvider = {
  id: 'driver',
  uf: 'BR',
  intervalMs: 0,
  status: () => ({ enabled: true }),
};
