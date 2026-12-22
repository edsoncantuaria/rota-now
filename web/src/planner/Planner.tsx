import { LocateFixed, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import type { Courier, PlanDetail, PlanResult, SavedPlan, StoreRef } from '../lib/types';
import { RouteCompare } from '../risk/RouteCompare';
import type { RiskRoute } from '../risk/types';
import { Button, Field, IconButton, Input, Segmented, Select } from '../ui/base';
import { Drawer, Section, useFeedback } from '../ui/overlay';
import { emptyPlace, newId, toPlanRequest, type Draft, type Place } from './model';
import { PlaceField } from './PlaceField';
import { PlanResultView, SavedPlans } from './PlanResultView';

export interface Picking {
  target: 'start' | 'end' | 'pickup' | 'dropoff' | 'single' | 'new-pair' | 'new-single';
  id?: string;
}

export interface PlannerState {
  draft: Draft;
  result: PlanResult | null;
  planId: string | null;
  sent: { courierId: string; planId: string } | null;
}

export function Planner({
  state,
  onState,
  picking,
  onPicking,
  couriers,
  places,
  compare,
  plans,
  orderCouriers,
  readOnly,
  onClose,
  onChanged,
}: {
  state: PlannerState;
  onState: (update: (current: PlannerState) => PlannerState) => void;
  picking: Picking | null;
  onPicking: (picking: Picking | null) => void;
  couriers: Courier[];
  places: StoreRef[];
  compare: { result: RiskRoute | null; onResult: (result: RiskRoute | null) => void };
  plans: SavedPlan[];
  orderCouriers: Record<string, string | null>;
  readOnly: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t, errorText } = useI18n();
  const { toast } = useFeedback();
  const { draft, result } = state;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const edit = (change: (d: Draft) => Draft) => {
    setProblem('');
    onState((s) => ({ ...s, draft: change(s.draft), result: null, planId: null, sent: null }));
  };

  const calculate = async (save = false) => {
    const request = toPlanRequest(draft, Date.now());
    if ('error' in request) {
      setProblem(t(request.error));
      return null;
    }
    setBusy(true);
    setProblem('');
    onPicking(null);
    try {
      const plan = await api<PlanResult>('/api/routes/plan', { body: { ...request.body, save } });
      onState((s) => ({ ...s, result: plan, planId: plan.planId ?? null }));
      return plan;
    } catch (error) {
      setProblem(errorText(error));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const persist = async (): Promise<string | null> => {
    if (state.planId) return state.planId;
    const plan = await calculate(true);
    if (plan?.planId) onChanged();
    return plan?.planId ?? null;
  };

  const send = async (courierId: string) => {
    const planId = await persist();
    if (!planId) return;
    setBusy(true);
    try {
      await api(`/api/routes/plans/${planId}/assign`, { body: { courierId } });
      let skipped = 0;
      for (const pair of draft.pairs) {
        if (!pair.orderId) continue;
        const current = orderCouriers[pair.orderId] ?? null;
        if (current === courierId) continue;
        await api(`/api/orders/${pair.orderId}/assign`, {
          body: { courierId, expectedCourierId: current },
        }).catch(() => (skipped += 1));
      }
      if (skipped) toast(t('planner.busy', { n: skipped }), 'bad');
      onState((s) => ({ ...s, planId, sent: { courierId, planId } }));
      onChanged();
    } catch (error) {
      toast(errorText(error), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const openSaved = async (id: string) => {
    try {
      const { plan } = await api<{ plan: PlanDetail }>(`/api/routes/plans/${id}`);
      if (!plan.result) return;
      onState((s) => ({
        ...s,
        result: plan.result,
        planId: plan.id,
        sent: plan.assignedCourierId
          ? { courierId: plan.assignedCourierId, planId: plan.id }
          : null,
      }));
    } catch (error) {
      toast(errorText(error), 'bad');
    }
  };

  const picks = (target: Picking['target'], id?: string) =>
    picking?.target === target && picking.id === id;
  const toggle = (target: Picking['target'], id?: string) =>
    onPicking(picks(target, id) ? null : { target, ...(id ? { id } : {}) });

  const field = (
    label: string,
    place: Place,
    target: Picking['target'],
    id: string | undefined,
    change: (next: Place) => void,
  ) => (
    <div>
      <PlaceField
        label={label}
        text={place.text}
        located={place.lat !== null}
        picking={picks(target, id)}
        onText={(text) => change({ ...place, text, lat: null, lng: null })}
        onPick={(point, text) => change({ ...place, ...point, text })}
        onPickOnMap={() => toggle(target, id)}
        saved={places}
      />
      {draft.windows && target !== 'end' && (
        <div className="mt-1 grid grid-cols-3 gap-1">
          {(['readyFrom', 'dueBy', 'dwell'] as const)
            .filter((key) => target !== 'start' || key === 'readyFrom')
            .map((key) => (
              <Field
                key={key}
                label={t(
                  key === 'readyFrom'
                    ? 'planner.ready'
                    : key === 'dueBy'
                      ? 'planner.dueBy'
                      : 'planner.dwell',
                )}
              >
                {(props) => (
                  <Input
                    {...props}
                    aria-label={`${label}: ${t(key === 'readyFrom' ? 'planner.ready' : key === 'dueBy' ? 'planner.dueBy' : 'planner.dwell')}`}
                    className="num"
                    inputMode="numeric"
                    placeholder={key === 'dwell' ? '3' : 'HH:MM'}
                    maxLength={5}
                    value={place[key]}
                    onChange={(e) => change({ ...place, [key]: e.target.value })}
                  />
                )}
              </Field>
            ))}
        </div>
      )}
    </div>
  );

  return (
    <Drawer title={t('planner.title')} onClose={onClose} side="left">
      {!readOnly && (
        <>
          <Section title={t('planner.start')}>
            <Segmented
              label={t('planner.windows')}
              className="mb-3"
              value={draft.windows ? 'windows' : 'simple'}
              onChange={(v) => edit((d) => ({ ...d, windows: v === 'windows' }))}
              options={[
                { id: 'simple', label: t('planner.simple') },
                { id: 'windows', label: t('planner.windows') },
              ]}
            />
            {draft.windows && (
              <div className="mb-2 grid grid-cols-2 gap-2">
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
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-soft">{t('planner.vehicle')}</span>
                  <Select
                    label={t('planner.vehicle')}
                    value={draft.vehicle}
                    onChange={(v) => edit((d) => ({ ...d, vehicle: v as Draft['vehicle'] }))}
                    options={[
                      { id: 'moto', label: t('vehicle.moto') },
                      { id: 'bike', label: t('vehicle.bike') },
                    ]}
                  />
                </div>
              </div>
            )}
            {field(t('planner.start'), draft.start, 'start', undefined, (start) =>
              edit((d) => ({ ...d, start })),
            )}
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
                {field(t('planner.end'), draft.end, 'end', undefined, (end) =>
                  edit((d) => ({ ...d, end })),
                )}
              </div>
            )}
          </Section>

          <Section title={t('planner.pairs')}>
            <ul className="flex flex-col gap-2">
              {draft.pairs.map((pair, index) => (
                <li
                  key={pair.id}
                  className="rounded-[3px] border border-line p-2"
                  data-testid="pair"
                >
                  <div className="flex items-center justify-between">
                    <span className="eyebrow">{t('planner.pair', { n: index + 1 })}</span>
                    <IconButton
                      label={`${t('common.remove')}: ${t('planner.pair', { n: index + 1 })}`}
                      onClick={() =>
                        edit((d) => ({ ...d, pairs: d.pairs.filter((p) => p.id !== pair.id) }))
                      }
                    >
                      <Trash2 size={15} />
                    </IconButton>
                  </div>
                  <div className="flex flex-col gap-2">
                    {(['pickup', 'dropoff'] as const).map((side) => (
                      <div key={side}>
                        {field(
                          `${t(side === 'pickup' ? 'order.pickup' : 'order.dropoff')} ${index + 1}`,
                          pair[side],
                          side,
                          pair.id,
                          (place) =>
                            edit((d) => ({
                              ...d,
                              pairs: d.pairs.map((p) =>
                                p.id === pair.id ? { ...p, [side]: place } : p,
                              ),
                            })),
                        )}
                      </div>
                    ))}
                  </div>
                </li>
              ))}
              {draft.singles.map((single, index) => (
                <li
                  key={single.id}
                  className="rounded-[3px] border border-dashed border-line p-2"
                  data-testid="single"
                >
                  <div className="mb-1 flex items-center gap-2">
                    <Segmented
                      label={t('planner.single')}
                      className="flex-1"
                      value={single.type}
                      onChange={(type) =>
                        edit((d) => ({
                          ...d,
                          singles: d.singles.map((s) => (s.id === single.id ? { ...s, type } : s)),
                        }))
                      }
                      options={[
                        { id: 'pickup', label: t('planner.singlePickup') },
                        { id: 'dropoff', label: t('planner.singleDropoff') },
                      ]}
                    />
                    <IconButton
                      label={`${t('common.remove')}: ${t('planner.single')} ${index + 1}`}
                      onClick={() =>
                        edit((d) => ({
                          ...d,
                          singles: d.singles.filter((s) => s.id !== single.id),
                        }))
                      }
                    >
                      <Trash2 size={15} />
                    </IconButton>
                  </div>
                  {field(
                    `${t('planner.single')} ${index + 1}`,
                    single.place,
                    'single',
                    single.id,
                    (place) =>
                      edit((d) => ({
                        ...d,
                        singles: d.singles.map((s) => (s.id === single.id ? { ...s, place } : s)),
                      })),
                  )}
                </li>
              ))}
            </ul>
            {picking?.target === 'new-pair' && (
              <p role="status" className="mt-2 rounded-[3px] border border-select p-2 text-[13px]">
                {t(picking.id ? 'planner.clickDropoff' : 'planner.clickPickup')}
              </p>
            )}
            {picking && picking.target !== 'new-pair' && (
              <p role="status" className="mt-2 rounded-[3px] border border-select p-2 text-[13px]">
                {t('planner.clickPoint')}
              </p>
            )}
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <Button
                aria-pressed={picking?.target === 'new-pair'}
                onClick={() =>
                  onPicking(picking?.target === 'new-pair' ? null : { target: 'new-pair' })
                }
              >
                <LocateFixed size={15} />
                {t('planner.pairOnMap')}
              </Button>
              <Button
                onClick={() =>
                  edit((d) => ({
                    ...d,
                    pairs: [
                      ...d.pairs,
                      { id: newId(), pickup: emptyPlace(), dropoff: emptyPlace() },
                    ],
                  }))
                }
              >
                <Plus size={15} />
                {t('planner.addPair')}
              </Button>
              <Button
                aria-pressed={picking?.target === 'new-single'}
                onClick={() =>
                  onPicking(picking?.target === 'new-single' ? null : { target: 'new-single' })
                }
              >
                <LocateFixed size={15} />
                {t('planner.singleOnMap')}
              </Button>
              <Button
                onClick={() =>
                  edit((d) => ({
                    ...d,
                    singles: [...d.singles, { id: newId(), type: 'dropoff', place: emptyPlace() }],
                  }))
                }
              >
                <Plus size={15} />
                {t('planner.addSingle')}
              </Button>
            </div>
          </Section>
          <div className="sticky bottom-0 z-10 border-b border-line bg-sheet px-4 py-3">
            {problem && (
              <p role="alert" className="mb-2 text-[13px] text-danger">
                {problem}
              </p>
            )}
            <Button
              variant="primary"
              className="w-full"
              disabled={busy}
              onClick={() => calculate()}
            >
              {busy ? t('planner.calculating') : t('planner.calculate')}
            </Button>
          </div>
        </>
      )}

      {result && (
        <PlanResultView
          result={result}
          saved={!!state.planId}
          sent={state.sent}
          couriers={couriers}
          plans={plans}
          busy={busy}
          readOnly={readOnly}
          onSave={async () => {
            if (await persist()) toast(t('planner.planSaved'));
          }}
          onSend={send}
        />
      )}

      {result && (
        <Section title={t('risk.compareTitle')}>
          <RouteCompare
            stops={result.stops.map(({ lat, lng, label }) => ({ lat, lng, label }))}
            vehicle={draft.vehicle}
            readOnly={readOnly}
            result={compare.result}
            onResult={compare.onResult}
          />
        </Section>
      )}

      {plans.length > 0 && <SavedPlans plans={plans} onOpen={openSaved} />}
    </Drawer>
  );
}
