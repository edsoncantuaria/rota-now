import type { Vehicle } from './types';

export const FLEET = ['truck', 'van', 'car', 'moto'] as const satisfies readonly Vehicle[];
