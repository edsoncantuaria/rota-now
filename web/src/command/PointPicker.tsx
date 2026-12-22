import { MapPin } from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '../i18n';
import { useConfig } from '../lib/config';
import type { LatLng } from '../lib/types';
import { MapView } from '../map/MapView';
import { PlaceField } from '../planner/PlaceField';
import { Button } from '../ui/base';

/** A one-off address: found by search, or clicked on a small map and then described. */
export function PointPicker({
  label,
  text,
  point,
  error,
  onText,
  onPoint,
}: {
  label: string;
  text: string;
  point: LatLng | null;
  error?: string | undefined;
  onText: (text: string) => void;
  onPoint: (point: LatLng | null) => void;
}) {
  const { t } = useI18n();
  const config = useConfig();
  const [onMap, setOnMap] = useState(false);

  return (
    <div>
      <PlaceField
        label={label}
        text={text}
        located={!!point}
        error={error}
        onText={(next) => {
          onText(next);
          // A pin placed by hand stays while the address is being typed.
          if (!onMap) onPoint(null);
        }}
        onPick={(picked, found) => {
          onPoint(picked);
          onText(found.slice(0, 160));
        }}
      />
      <div className="mt-1 flex items-center justify-between gap-2">
        <p className="text-xs text-soft" aria-live="polite">
          {point ? (
            <span className="num text-route">
              {t('new.pinned')} · {point.lat.toFixed(5)}, {point.lng.toFixed(5)}
            </span>
          ) : (
            t('new.addressHint')
          )}
        </p>
        <Button variant="quiet" aria-expanded={onMap} onClick={() => setOnMap((v) => !v)}>
          <MapPin size={15} />
          {t('place.pickOnMap')}
        </Button>
      </div>
      {onMap && (
        <div className="relative mt-1 h-52 overflow-hidden rounded-[3px] border border-line">
          <MapView
            config={config}
            onClick={onPoint}
            pins={point ? [{ id: 'picked', text: '•', label, ...point }] : []}
            fit={point ? [point] : []}
            fitKey={point ? 'first' : 'none'}
          />
        </div>
      )}
    </div>
  );
}
