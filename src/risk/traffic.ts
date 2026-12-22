/* Travel-time factor. Without a verified provider it is an estimate by hour, and says so. */
import { localClock } from './score';

export interface TrafficEstimate {
  source: 'hourly_model' | 'provider';
  factor: number;
  label: string;
}

export interface TrafficProvider {
  id: string;
  estimate(departAt: number): Promise<TrafficEstimate>;
}

export const HOURLY_LABEL = 'estimate by time of day';

export function hourlyFactor(at: number): number {
  const { hour, weekend } = localClock(at);
  if (hour < 6 || hour >= 22) return 1;
  if (weekend) return hour >= 10 && hour < 19 ? 1.15 : 1.05;
  if (hour >= 7 && hour < 10) return 1.45;
  if (hour >= 17 && hour < 20) return 1.55;
  return hour >= 10 && hour < 17 ? 1.2 : 1.15;
}

export const hourlyModel: TrafficProvider = {
  id: 'hourly_model',
  estimate: async (departAt) => ({
    source: 'hourly_model',
    factor: hourlyFactor(departAt),
    label: HOURLY_LABEL,
  }),
};

/**
 * Plug point for a commercial feed (TRAFFIC_PROVIDER / TRAFFIC_API_KEY). No adapter ships today,
 * so any configured name falls back to the hourly model with a warning.
 */
export function trafficProvider(env: { TRAFFIC_PROVIDER?: string }): {
  provider: TrafficProvider;
  warning: string | null;
} {
  const wanted = env.TRAFFIC_PROVIDER?.trim();
  return {
    provider: hourlyModel,
    warning: wanted && wanted !== 'hourly_model' ? 'traffic_provider_unsupported' : null,
  };
}
