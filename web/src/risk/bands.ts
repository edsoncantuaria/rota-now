import { isKey, type Key } from '../i18n';
import type { Band, MapZone, RiskZone } from './types';

export const BAND_COLORS: Record<Band, string> = {
  free: '#4f9d7f',
  attention: '#ca8a04',
  high: '#ea580c',
  critical: '#b91c1c',
};

export const SAFE_COLOR = '#0a7b5a';
export const FAST_COLOR = '#1d4ed8';

type T = (key: Key, values?: Record<string, string | number>) => string;

/** Translates a code from the server, keeping the code itself when there is no sentence for it. */
const known = (key: string, fallback: string, t: T): string => (isKey(key) ? t(key) : fallback);

export const sourceText = (source: string, t: T): string =>
  known(`risk.source.${source}`, source, t);

export const reasonText = (reason: string, t: T): string =>
  known(`risk.reason.${reason}`, reason, t);

export const zoneName = (zone: Pick<RiskZone, 'kind' | 'name'>, t: T): string => {
  if (zone.kind === 'event') return reasonText(zone.name, t);
  // Public statistics come per police district, named by its code at the source.
  const district = /^CISP (\d+)$/.exec(zone.name)?.[1];
  return district ? t('risk.district', { n: district }) : zone.name;
};

/** Polygons with their band colour and the sentence shown on hover: score and source. */
export function mapZones(zones: readonly RiskZone[], t: T): MapZone[] {
  // Highest score last: it is drawn on top and is the one the tooltip names where areas overlap.
  return [...zones]
    .sort((a, b) => a.score - b.score)
    .flatMap((zone) =>
      // A district with no alert is still drawn; other free areas would only add noise.
      zone.band === 'free' && zone.kind !== 'cisp'
        ? []
        : [
            {
              id: zone.id,
              color: BAND_COLORS[zone.band],
              quiet: zone.band === 'free',
              geometry: zone.geometry,
              title: zoneName(zone, t),
              detail: [
                t(`risk.band.${zone.band}`),
                t('risk.score', { score: zone.score.toFixed(2) }),
                sourceText(zone.source, t),
                ...(zone.demo ? [t('risk.demo')] : []),
              ].join(' · '),
            },
          ],
    );
}
