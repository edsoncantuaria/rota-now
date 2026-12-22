/* GPS anti-fraud rules. Pure functions: what a ping (or check-in) says against what the
 * network and the previous pings say. Storage and alerts live in services/gps.ts. */
import { haversineM, type LatLng } from './geo';

export const GPS_SIGNALS = ['mock_gps', 'ip_mismatch', 'impossible_speed'] as const;
export type GpsSignal = (typeof GPS_SIGNALS)[number];

/** Farthest a fixed connection may be located from the device before it is suspicious. */
export const IP_LIMIT_M = 150_000;
/** Mobile carriers share gateways (CGNAT) that often geolocate to another state capital. */
export const IP_MOBILE_LIMIT_M = 600_000;
export const MAX_SPEED_KMH = 180;
export const MIN_JUMP_M = 2_000;

/** Speed shown to the dispatcher; implausible readings stay unknown instead of being displayed. */
export function shownSpeedKmh(speedMps: number | null | undefined): number | null {
  if (speedMps === null || speedMps === undefined) return null;
  const kmh = Math.round(speedMps * 3.6);
  return kmh > MAX_SPEED_KMH ? null : kmh;
}
/** Older points come from an offline queue: the current IP says nothing about them. */
export const IP_FRESH_MS = 10 * 60_000;

const MOBILE_CARRIER = /\b(vivo|telefonica|telefônica|claro|tim|oi|algar|movistar|t-mobile)\b/i;
/** Coarse bounding box of Brazil, used only to tell a foreign IP apart from a domestic one. */
const BRAZIL = { south: -33.8, north: 5.3, west: -74, east: -34.7 };

export interface IpGeo {
  lat: number;
  lng: number;
  country: string;
  city: string;
  org: string;
}

export interface GpsFix extends LatLng {
  at: number;
  accuracyM?: number | undefined;
  /** Speed the receiver itself reports. */
  speedMps?: number | undefined;
}

export interface IpCheck {
  mismatch: boolean;
  distanceM: number;
  country: string;
  city: string;
}

const inBrazil = (p: LatLng): boolean =>
  p.lat >= BRAZIL.south && p.lat <= BRAZIL.north && p.lng >= BRAZIL.west && p.lng <= BRAZIL.east;

/** Null when nothing can be said (no IP geolocation, or the fix is too old). */
export function checkIp(fix: GpsFix, ip: IpGeo | null, now: number): IpCheck | null {
  if (!ip || now - fix.at > IP_FRESH_MS) return null;
  const distanceM = Math.round(haversineM(fix, ip));
  const limit = MOBILE_CARRIER.test(ip.org) ? IP_MOBILE_LIMIT_M : IP_LIMIT_M;
  const foreign = ip.country !== '' && ip.country !== 'BR' && inBrazil(fix) && distanceM > 30_000;
  return {
    mismatch: foreign || distanceM > limit,
    distanceM,
    country: ip.country,
    city: ip.city,
  };
}

export interface SpeedJump {
  kmh: number;
  distanceM: number;
}

/**
 * Fastest impossible hop along the fixes, ordered by the device timestamps so a flushed
 * offline queue is judged by when the points were taken, not by when they arrived.
 */
export function impossibleJump(fixes: readonly GpsFix[]): SpeedJump | null {
  const ordered = [...fixes].sort((a, b) => a.at - b.at);
  let worst: SpeedJump | null = null;
  for (let i = 1; i < ordered.length; i += 1) {
    const a = ordered[i - 1] as GpsFix;
    const b = ordered[i] as GpsFix;
    const noise = (a.accuracyM ?? 0) + (b.accuracyM ?? 0);
    const distanceM = haversineM(a, b) - noise;
    if (distanceM <= MIN_JUMP_M) continue;
    const seconds = Math.max(1, (b.at - a.at) / 1000);
    const kmh = (distanceM / seconds) * 3.6;
    if (kmh > MAX_SPEED_KMH && (!worst || kmh > worst.kmh))
      worst = { kmh: Math.round(kmh), distanceM: Math.round(distanceM) };
  }
  return worst;
}
