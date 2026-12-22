/* What the risk features add on top of the Command Center scene. */
import type { useI18n } from '../i18n';
import type { Alert, LatLng } from '../lib/types';
import type { MapLine, MapPin } from '../map/MapView';
import { FAST_COLOR, mapZones, reasonText, SAFE_COLOR } from './bands';
import type { RiskRoute, RiskZone } from './types';

export function riskOverlay({
  scene,
  comparison,
  drawing,
  alerts,
  layer,
  t,
}: {
  scene: { lines: MapLine[]; pins: MapPin[] };
  comparison: RiskRoute | null;
  drawing: LatLng[] | null;
  alerts: Alert[];
  layer: RiskZone[];
  t: ReturnType<typeof useI18n>['t'];
}) {
  const lines: MapLine[] = comparison
    ? [
        {
          id: 'risk-safe',
          color: SAFE_COLOR,
          coordinates: comparison.safe.geometry.coordinates,
          width: 6,
        },
        {
          id: 'risk-fast',
          color: FAST_COLOR,
          coordinates: comparison.fast.geometry.coordinates,
          dashed: true,
        },
      ]
    : [...scene.lines];
  const pins: MapPin[] = [...scene.pins];

  for (const alert of alerts) {
    if (alert.type !== 'detour') continue;
    pins.push({
      id: `detour-${alert.id}`,
      text: '!',
      label: reasonText(String(alert.data.reason), t),
      bad: true,
      round: true,
      lat: Number(alert.data.lat),
      lng: Number(alert.data.lng),
    });
  }

  const suggestion = comparison?.safe_pickup_suggestion;
  if (suggestion)
    pins.push({ id: 'safe-point', text: 'S', label: t('risk.safePoint'), ...suggestion });

  if (drawing) {
    drawing.forEach((point, i) =>
      pins.push({ id: `draw-${i}`, text: String(i + 1), label: t('risk.draw'), ...point }),
    );
    if (drawing.length > 1)
      lines.push({
        id: 'sketch',
        color: '#b91c1c',
        coordinates: [...drawing, drawing[0]!].map((p) => [p.lng, p.lat]),
        width: 3,
      });
  }

  const fit = comparison
    ? [...comparison.safe.geometry.coordinates, ...comparison.fast.geometry.coordinates].map(
        ([lng, lat]) => ({ lat, lng }),
      )
    : null;

  return { lines, pins, fit, zones: mapZones(comparison ? comparison.zones : layer, t) };
}
