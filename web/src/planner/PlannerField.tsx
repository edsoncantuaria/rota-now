import { useI18n, type Key } from '../i18n';
import type { StoreRef } from '../lib/types';
import { Field, Input } from '../ui/base';
import type { Place } from './model';
import { PlaceField } from './PlaceField';
import type { Picking } from './Planner';

const WINDOW_FIELDS = [
  ['readyFrom', 'planner.ready'],
  ['dueBy', 'planner.dueBy'],
  ['dwell', 'planner.dwell'],
] as const satisfies readonly (readonly [keyof Place, Key])[];

export interface FieldContext {
  windows: boolean;
  places: StoreRef[];
  picking: Picking | null;
  onPicking: (picking: Picking | null) => void;
}

/** A planner address, with its time window when the plan uses windows. */
export function PlannerField({
  context,
  label,
  place,
  target,
  id,
  onChange,
  onMine,
  problem,
  titled,
}: {
  context: FieldContext;
  label: string;
  place: Place;
  target: Picking['target'];
  id?: string | undefined;
  onChange: (next: Place) => void;
  onMine?: (() => void) | undefined;
  problem?: string | undefined;
  titled?: boolean;
}) {
  const { t } = useI18n();
  const { picking, onPicking, windows, places } = context;
  const picks = picking?.target === target && picking.id === id;
  return (
    <div>
      <PlaceField
        label={label}
        text={place.text}
        located={place.lat !== null}
        approximate={place.approximate}
        picking={picks}
        saved={places}
        onText={(text) => onChange({ ...place, text, lat: null, lng: null })}
        onPick={(point, text, approximate) =>
          onChange({ ...place, ...point, text, approximate, fromMap: false })
        }
        initialMode={place.fromMap ? 'map' : 'type'}
        onMap={(active) => {
          if (active) onPicking({ target, ...(id ? { id } : {}) });
          else if (picks) onPicking(null);
        }}
        onMine={onMine}
        error={problem}
        titled={titled ?? false}
      />
      {windows && target !== 'end' && (
        <div className="mt-1 grid grid-cols-3 gap-1">
          {WINDOW_FIELDS.filter(([key]) => target !== 'start' || key === 'readyFrom').map(
            ([key, name]) => (
              <Field key={key} label={t(name)}>
                {(props) => (
                  <Input
                    {...props}
                    aria-label={`${label}: ${t(name)}`}
                    className="num"
                    inputMode="numeric"
                    placeholder={key === 'dwell' ? '3' : 'HH:MM'}
                    maxLength={5}
                    value={place[key]}
                    onChange={(e) => onChange({ ...place, [key]: e.target.value })}
                  />
                )}
              </Field>
            ),
          )}
        </div>
      )}
    </div>
  );
}
