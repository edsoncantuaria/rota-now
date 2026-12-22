/* The fleet and its own line icons (24×24, stroked), shared by React and the map markers. */
import type { Vehicle } from './types';

export const FLEET = ['truck', 'van', 'car', 'moto'] as const satisfies readonly Vehicle[];

const wheels = (left: number, right: number) =>
  `M${left - 2} 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0 M${right - 2} 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0`;

export const VEHICLE_PATHS: Record<Vehicle, string> = {
  truck: `M2 5h12v12H9 M5 17H2V5 M14 9h4l4 4v4h-2 M16 17h-2 ${wheels(7, 18)}`,
  van: `M5 17H2V8a2 2 0 0 1 2-2h11l6 6a2 2 0 0 1 1 2v3h-2 M15 17H9 M14 6v6h7 M8 6v6 ${wheels(7, 17)}`,
  car: `M5 17H3v-4l3-6h10l3 6h2v4h-2 M15 17H9 M3 13h16 ${wheels(7, 17)}`,
  moto: `M9 16h4l3-6h-5l-2 3H6 M15 6h3l1 5 ${wheels(5, 19)}`,
  bike: `M5 17l5-8h6l3 8 M10 9l3 8H5 M9 6h3 M16 9V6h2 ${wheels(5, 19)}`,
};
