import { Navigation } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { reverseGeocode } from '../lib/geocode';
import { requestLocation, useMyLocation } from '../lib/geolocation';
import { FLEET } from '../lib/vehicles';
import { Button, cx, Field, Input, Segmented } from '../ui/base';
import { Section } from '../ui/overlay';
import { VehicleIcon } from '../ui/VehicleIcon';
import { placeAt, type Draft } from './model';
import { PlannerField, type FieldContext } from './PlannerField';
import { StepFooter } from './StepFooter';

export const startReady = (draft: Draft): boolean =>
  draft.start.lat !== null && (draft.endMode === 'return' || draft.end.lat !== null);

export function StepStart({
  draft,
  context,
  edit,
  onContinue,
}: {
  draft: Draft;
  context: FieldContext;
  edit: (change: (d: Draft) => Draft) => void;
  onContinue: () => void;
}) {
  const { t, errorText } = useI18n();
  const me = useMyLocation();
  const [problem, setProblem] = useState('');

  // Asked once when the planner opens; a refusal stays quiet until the button is used.
  useEffect(() => {
    void requestLocation();
  }, []);

  const useMine = async () => {
    setProblem('');
    const found = await requestLocation();
    if (!found.point) {
      setProblem(t(found.status === 'denied' ? 'location.denied' : 'location.unavailable'));
      return;
    }
    const address = await reverseGeocode(found.point).catch((error) => {
      setProblem(errorText(error));
      return '';
    });
    const start = placeAt(found.point, address || undefined);
    edit((d) => ({ ...d, start: { ...start, readyFrom: d.start.readyFrom } }));
  };

  return (
    <div className="anim-step">
      <Section title={t('planner.start')}>
        <Button className="mb-2 w-full" disabled={me.status === 'asking'} onClick={useMine}>
          <Navigation size={15} />
          {t('location.use')}
        </Button>
        {problem && (
          <p role="alert" className="mb-2 text-[13px] text-danger">
            {problem}
          </p>
        )}
        <PlannerField
          context={context}
          label={t('planner.start')}
          place={draft.start}
          target="start"
          onChange={(start) => edit((d) => ({ ...d, start }))}
        />
        <Segmented
          label={t('planner.end')}
          className="mt-3"
          value={draft.endMode}
          onChange={(endMode) => edit((d) => ({ ...d, endMode }))}
          options={[
            { id: 'return', label: t('planner.return') },
            { id: 'end', label: t('planner.endAt') },
          ]}
        />
        {draft.endMode === 'end' && (
          <div className="mt-2">
            <PlannerField
              context={context}
              label={t('planner.end')}
              place={draft.end}
              target="end"
              onChange={(end) => edit((d) => ({ ...d, end }))}
            />
          </div>
        )}
      </Section>
      <Section title={t('planner.vehicle')}>
        <div role="radiogroup" aria-label={t('planner.vehicle')} className="grid grid-cols-4 gap-1">
          {FLEET.map((vehicle) => (
            <button
              key={vehicle}
              type="button"
              role="radio"
              aria-checked={draft.vehicle === vehicle}
              onClick={() => edit((d) => ({ ...d, vehicle }))}
              className={cx(
                'lift flex min-h-14 flex-col items-center justify-center gap-1 rounded-[6px] border px-1 text-[11px] leading-tight font-semibold',
                draft.vehicle === vehicle ? 'border-route text-route' : 'border-line text-soft',
              )}
            >
              <VehicleIcon vehicle={vehicle} />
              {t(`vehicle.${vehicle}`)}
            </button>
          ))}
        </div>
        <Segmented
          label={t('planner.windows')}
          className="mt-3"
          value={draft.windows ? 'windows' : 'simple'}
          onChange={(v) => edit((d) => ({ ...d, windows: v === 'windows' }))}
          options={[
            { id: 'simple', label: t('planner.simple') },
            { id: 'windows', label: t('planner.windows') },
          ]}
        />
        {draft.windows && (
          <div className="mt-2">
            <Field label={t('planner.departure')}>
              {(props) => (
                <Input
                  {...props}
                  className="num"
                  inputMode="numeric"
                  placeholder="HH:MM"
                  maxLength={5}
                  value={draft.departure}
                  onChange={(e) => edit((d) => ({ ...d, departure: e.target.value }))}
                />
              )}
            </Field>
          </div>
        )}
      </Section>
      <StepFooter>
        <Button
          variant="primary"
          className="flex-1"
          disabled={!startReady(draft)}
          onClick={onContinue}
        >
          {t('planner.continue')}
        </Button>
      </StepFooter>
    </div>
  );
}
