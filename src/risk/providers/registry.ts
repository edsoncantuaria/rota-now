import { dataRio } from './data-rio';
import { driverDetour } from './driver-detour';
import { fogoCruzado } from './fogo-cruzado';
import { ispDados } from './isp-dados';
import { manualDraw } from './manual-draw';
import type { RiskDataProvider } from './provider';

/** District statistics run before the favelas that inherit them. */
export const PROVIDERS: RiskDataProvider[] = [
  ispDados,
  dataRio,
  fogoCruzado,
  manualDraw,
  driverDetour,
];
