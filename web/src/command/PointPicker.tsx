import { useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { useConfig } from '../lib/config';
import { reverseGeocode } from '../lib/geocode';
import type { LatLng } from '../lib/types';
import { MapView } from '../map/MapView';
import { PlaceField } from '../planner/PlaceField';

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
  const { t, errorText } = useI18n();
  const config = useConfig();
  const [approximate, setApproximate] = useState(false);
  const [problem, setProblem] = useState('');
  // A point clicked on the map stays where it is while the text is edited.
  const byHand = useRef(false);

  const clicked = (picked: LatLng) => {
    byHand.current = true;
    setApproximate(false);
    setProblem('');
    onPoint(picked);
    reverseGeocode(picked).then(
      (address) => address && onText(address),
      (failure) => setProblem(errorText(failure)),
    );
  };

  return (
    <div>
      <PlaceField
        label={label}
        text={text}
        located={!!point}
        approximate={approximate}
        error={error || problem || undefined}
        onText={(next) => {
          onText(next);
          // A pin placed by hand stays while the address is being typed.
          if (!byHand.current) onPoint(null);
        }}
        onPick={(picked, found, rough) => {
          byHand.current = false;
          setApproximate(rough);
          onPoint(picked);
          onText(found.slice(0, 160));
        }}
        onMap={() => undefined}
        mapSlot={
          <div className="relative mt-1.5 h-52 overflow-hidden rounded-[6px] border border-line">
            <MapView
              config={config}
              onClick={clicked}
              pins={point ? [{ id: 'picked', text: '•', label, ...point }] : []}
              fit={point ? [point] : []}
              fitKey={point && !byHand.current ? `${point.lat},${point.lng}` : 'by-hand'}
            />
          </div>
        }
      />
      {point && (
        <p className="num mt-1 text-xs text-route" aria-live="polite">
          {t('new.pinned')} · {point.lat.toFixed(5)}, {point.lng.toFixed(5)}
        </p>
      )}
    </div>
  );
}
