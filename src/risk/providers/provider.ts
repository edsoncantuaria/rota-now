/* Ingestion is decoupled: one adapter per source, one registry. A new state is a new adapter. */
import type { Env } from '../../env';
import type { RiskEventInput, RiskZoneInput, ZoneRecord } from '../types';

export interface ProviderContext {
  env: Env;
  fetch: typeof fetch;
  now: number;
  /** Public zones already stored, so an adapter can refresh statistics over known geometry. */
  zones: () => Promise<ZoneRecord[]>;
  /** What the run has to say beyond its records. */
  report?: (report: SyncReport) => void;
}

export interface SyncReport {
  /** State codes read in full or up to the page cap. */
  states?: string[];
  /** The page cap was reached: older records were left out. */
  truncated?: boolean;
  /** No call to this source before this moment. */
  rateLimitedUntil?: number;
  /** Part of the run failed although some records arrived. */
  error?: string;
}

export interface ProviderStatus {
  enabled: boolean;
  reason?: string;
}

export type ZoneUpsert = RiskZoneInput & { provider?: string };

export interface RiskDataProvider {
  id: string;
  uf: string[] | 'BR';
  /** How often the scheduled sync runs it. */
  intervalMs: number;
  status(env: Env): ProviderStatus;
  fetchZones?(ctx: ProviderContext): Promise<ZoneUpsert[]>;
  fetchEvents?(ctx: ProviderContext): Promise<RiskEventInput[]>;
}
