import { MapPin } from 'lucide-react';
import { useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { useConfig } from '../lib/config';
import { reverseGeocode } from '../lib/geocode';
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
  const { t, errorText } = useI18n();
  const config = useConfig();
  const [onMap, setOnMap] = useState(false);
  const [approximate, setApproximate] = useState(false);
  const [problem, setProblem] = useState('');
  // A point clicked on the map stays where it is while the text is edited.
  const byHand = useRef(false);
  const shown = onMap || !!point;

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
        <Button variant="quiet" aria-expanded={shown} onClick={() => setOnMap((v) => !v)}>
          <MapPin size={15} />
          {t('place.pickOnMap')}
        </Button>
      </div>
      {shown && (
        <div className="relative mt-1 h-52 overflow-hidden rounded-[6px] border border-line">
          <MapView
            config={config}
            onClick={clicked}
            pins={point ? [{ id: 'picked', text: '•', label, ...point }] : []}
            fit={point ? [point] : []}
            fitKey={point && !byHand.current ? `${point.lat},${point.lng}` : 'by-hand'}
          />
        </div>
      )}
    </div>
  );
}
