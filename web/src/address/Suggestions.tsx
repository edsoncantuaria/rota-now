import { MapPin, Store } from 'lucide-react';
import { useI18n } from '../i18n';
import { searchCredit, type GeoResult } from '../lib/geocode';
import type { StoreRef } from '../lib/types';

const ROW =
  'flex min-h-10 w-full items-center gap-2 px-2.5 py-1.5 text-left text-[13px] hover:bg-wash';

/** Registered places and provider suggestions under the street field. */
export function Suggestions({
  places,
  results,
  onPlace,
  onResult,
}: {
  places: StoreRef[];
  results: GeoResult[];
  onPlace: (place: StoreRef) => void;
  onResult: (result: GeoResult) => void;
}) {
  const { t } = useI18n();
  if (!places.length && !results.length) return null;
  return (
    <ul className="anim-pop origin-top mt-1 max-h-56 divide-y divide-line overflow-y-auto rounded-[6px] border border-line bg-sheet">
      {places.map((s) => (
        <li key={s.id}>
          <button type="button" className={ROW} onClick={() => onPlace(s)}>
            <Store size={14} aria-hidden="true" className="shrink-0 text-route" />
            <span className="truncate">{s.name}</span>
          </button>
        </li>
      ))}
      {results.map((r) => (
        <li key={`${r.lat},${r.lng},${r.label}`}>
          <button type="button" className={ROW} onClick={() => onResult(r)}>
            <MapPin size={14} aria-hidden="true" className="shrink-0 text-soft" />
            <span className="min-w-0">
              {r.label}
              {r.approximate && (
                <span className="block text-xs text-warn-ink">{t('place.approximate')}</span>
              )}
            </span>
          </button>
        </li>
      ))}
      {searchCredit(results) && (
        <li className="px-2.5 py-1 text-right text-[11px] text-soft">{searchCredit(results)}</li>
      )}
    </ul>
  );
}
