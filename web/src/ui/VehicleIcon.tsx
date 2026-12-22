import { Bike, Car, Motorbike, Truck, Van, type LucideIcon } from 'lucide-react';
import type { Vehicle } from '../lib/types';

const ICONS: Record<Vehicle, LucideIcon> = {
  truck: Truck,
  van: Van,
  car: Car,
  moto: Motorbike,
  bike: Bike,
};

export function VehicleIcon({ vehicle, size = 18 }: { vehicle: Vehicle; size?: number }) {
  const Icon = ICONS[vehicle];
  return <Icon size={size} aria-hidden="true" data-vehicle={vehicle} />;
}
