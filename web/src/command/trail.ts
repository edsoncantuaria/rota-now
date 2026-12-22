import type { LatLng, Replay } from '../lib/types';

/** Trail position at a moment, interpolated between the two surrounding GPS fixes. */
export function trailAt(trail: Replay['trail'], at: number): LatLng | null {
  const after = trail.findIndex((p) => p.at >= at);
  if (after === -1) return trail[trail.length - 1] ?? null;
  const b = trail[after]!;
  const a = trail[after - 1];
  if (!a) return b;
  const f = (at - a.at) / Math.max(1, b.at - a.at);
  return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f };
}
