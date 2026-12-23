/*
 * Fixed speed cameras mapped in OpenStreetMap (ODbL), from a file built beforehand by
 * scripts/risk/update-speed-cameras.ts. Nothing is queried while a user waits.
 */
import { bboxOfPoints, expandBBox, pathDistanceM } from './geo';
import snapshot from './seed/rio-speed-cameras.json';
import { inArea } from './sources';
import type { LngLat } from './types';

export const NEAR_M = 40;
const MARGIN_DEG = 0.001;

export interface SpeedCamera {
  id: string;
  lat: number;
  lng: number;
  maxspeed: number | null;
}

export interface CameraBase {
  attribution: string;
  /** Day the data was downloaded; null while no download ever succeeded. */
  collectedAt: string | null;
  cameras: SpeedCamera[];
}

export const cameraBase = snapshot as CameraBase;

export function camerasNear(
  safe: readonly LngLat[],
  fast: readonly LngLat[],
  base: CameraBase = cameraBase,
) {
  const box = expandBBox(bboxOfPoints([...safe, ...fast]), MARGIN_DEG);
  const items = base.cameras.flatMap((camera) => {
    const at: LngLat = [camera.lng, camera.lat];
    if (!inArea(at, box)) return [];
    const on = [
      ...(pathDistanceM(at, safe) <= NEAR_M ? ['safe' as const] : []),
      ...(pathDistanceM(at, fast) <= NEAR_M ? ['fast' as const] : []),
    ];
    return on.length > 0 ? [{ ...camera, on }] : [];
  });
  return { items, collectedAt: base.collectedAt, attribution: base.attribution };
}
