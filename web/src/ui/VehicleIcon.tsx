import { VEHICLE_PATHS } from '../lib/vehicles';
import type { Vehicle } from '../lib/types';

export function VehicleIcon({ vehicle, size = 18 }: { vehicle: Vehicle; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-vehicle={vehicle}
    >
      <path d={VEHICLE_PATHS[vehicle]} />
    </svg>
  );
}
