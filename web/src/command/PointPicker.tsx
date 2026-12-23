import { useRef, useState } from 'react';
import { AddressFields } from '../address/AddressFields';
import { atPoint, isPinned, withPointAddress, type AddressValue } from '../address/model';
import { useI18n } from '../i18n';
import { useConfig } from '../lib/config';
import { reverseGeocode } from '../lib/geocode';
import type { LatLng } from '../lib/types';
import { MapView } from '../map/MapView';

/** A one-off address: its fields, located by search or clicked on a small map. */
export function PointPicker({
  label,
  value,
  error,
  missing,
  onChange,
}: {
  label: string;
  value: AddressValue;
  error?: string | undefined;
  missing?: Partial<Record<'street' | 'city', boolean>> | undefined;
  onChange: (value: AddressValue) => void;
}) {
  const { errorText } = useI18n();
  const config = useConfig();
  const [problem, setProblem] = useState('');
  // The reverse lookup answers later than the click.
  const latest = useRef(value);
  latest.current = value;
  const change = (next: AddressValue) => {
    latest.current = next;
    onChange(next);
  };

  const clicked = (point: LatLng) => {
    setProblem('');
    change(atPoint(latest.current, point));
    reverseGeocode(point).then(
      (found) => {
        const now = latest.current;
        if (found && now.lat === point.lat && now.lng === point.lng)
          change(withPointAddress(now, found));
      },
      (failure) => setProblem(errorText(failure)),
    );
  };

  const point = isPinned(value) ? { lat: value.lat!, lng: value.lng! } : null;
  return (
    <AddressFields
      label={label}
      value={value}
      onChange={change}
      error={error || problem || undefined}
      missing={missing}
      onMap={() => undefined}
      mapSlot={
        <div className="relative mt-1.5 h-52 overflow-hidden rounded-[6px] border border-line">
          <MapView
            config={config}
            onClick={clicked}
            pins={point ? [{ id: 'picked', text: '•', label, ...point }] : []}
            fit={point ? [point] : []}
            fitKey={point && !value.fromMap ? `${point.lat},${point.lng}` : 'by-hand'}
          />
        </div>
      }
    />
  );
}
