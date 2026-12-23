import { useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import type {
  Courier,
  Order,
  PlanDetail,
  PlanResult,
  Proposal,
  SavedPlan,
  StoreRef,
} from '../lib/types';
import { useReplaceGuard, type ChangeReply } from '../command/RouteChanges';
import { RouteCompare } from '../risk/RouteCompare';
import type { RiskRoute } from '../risk/types';
import { Button } from '../ui/base';
import { Drawer, Section, useFeedback } from '../ui/overlay';
import { toPlanRequest, type Draft } from './model';
import type { FieldContext } from './PlannerField';
import { PlanResultView, SavedPlans } from './PlanResultView';
import { StepFooter } from './StepFooter';
import { Stepper, type Step } from './Stepper';
import { startReady, StepStart } from './StepStart';
import { StepStops } from './StepStops';

export interface Picking {
  target: 'start' | 'end' | 'pickup' | 'dropoff' | 'single' | 'new-pair' | 'new-single';
  id?: string;
}

export interface PlannerState {
  step: Step;
  draft: Draft;
  result: PlanResult | null;
  planId: string | null;
  sent: { courierId: string; planId: string; proposalId?: string } | null;
}

export function Planner({
  state,
  onState,
  picking,
  onPicking,
  couriers,
  orders,
  places,
  compare,
  plans,
  proposals,
  readOnly,
  onClose,
  onChanged,
  onLoadOpen,
}: {
  state: PlannerState;
  onState: (update: (current: PlannerState) => PlannerState) => void;
  picking: Picking | null;
  onPicking: (picking: Picking | null) => void;
  couriers: Courier[];
  orders: Order[];
  places: StoreRef[];
  compare: { result: RiskRoute | null; onResult: (result: RiskRoute | null) => void };
  plans: SavedPlan[];
  proposals: Proposal[];
  readOnly: boolean;
  onClose: () => void;
  onChanged: () => void;
  /** Fills the draft with the open loads. */
  onLoadOpen: () => void;
}) {
  const { t, errorText } = useI18n();
  const { toast } = useFeedback();
  const { draft, result } = state;
  const [busy, setBusy] = useState(false);
  const replace = useReplaceGuard();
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
      onState((s) => ({ ...s, step: 3, result: plan, planId: plan.planId ?? null }));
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
      if (!(await replace.allow([courierId]))) return;
      // The server hands over the loads with the route, or asks the driver when already out.
      const reply = await api<ChangeReply>(`/api/routes/plans/${planId}/assign`, {
        body: { courierId },
      });
      if (reply.skipped) toast(t('planner.busy', { n: reply.skipped }), 'bad');
      if (reply.held) toast(t('planner.held', { n: reply.held }), 'bad');
      onState((s) => ({
        ...s,
        planId,
        sent: { courierId, planId, proposalId: reply.proposal?.id },
      }));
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
        step: 3,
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

  const go = (step: Step) => {
    onPicking(null);
    setProblem('');
    onState((s) => ({ ...s, step }));
  };
  const step: Step = readOnly ? 3 : state.step;
  // The step slides in from the side it comes from.
  const shown = useRef({ step, back: false });
  if (shown.current.step !== step) shown.current = { step, back: step < shown.current.step };
  const reachable: Step = result ? 3 : startReady(draft) ? 2 : 1;
  const context: FieldContext = { windows: draft.windows, places, picking, onPicking };

  return (
    <Drawer title={t('planner.title')} onClose={onClose} side="left">
      {!readOnly && <Stepper step={step} reachable={reachable} onStep={go} />}

      <div data-direction={shown.current.back ? 'back' : 'forward'}>
        {step === 1 && (
          <StepStart draft={draft} context={context} edit={edit} onContinue={() => go(2)} />
        )}

        {step === 2 && (
          <StepStops
            draft={draft}
            context={context}
            edit={edit}
            busy={busy}
            problem={problem}
            onLoadOpen={onLoadOpen}
            onBack={() => go(1)}
            onCalculate={() => void calculate()}
          />
        )}

        {step === 3 && (
          <div className="anim-step">
            {result && (
              <>
                <Section title={t('risk.compareTitle')}>
                  <RouteCompare
                    stops={result.stops.map(({ lat, lng, label }) => ({ lat, lng, label }))}
                    vehicle={draft.vehicle}
                    readOnly={readOnly}
                    result={compare.result}
                    onResult={compare.onResult}
                    auto
                  />
                </Section>
                <PlanResultView
                  result={result}
                  loads={orders.filter((o) => draft.pairs.some((p) => p.orderId === o.id))}
                  saved={!!state.planId}
                  sent={state.sent}
                  proposal={proposals.find((p) => p.id === state.sent?.proposalId)}
                  couriers={couriers}
                  plans={plans}
                  busy={busy}
                  readOnly={readOnly}
                  onSave={async () => {
                    if (await persist()) toast(t('planner.planSaved'));
                  }}
                  onSend={send}
                />
              </>
            )}
            {!readOnly && (
              <StepFooter problem={problem}>
                <Button onClick={() => go(2)}>{t('common.back')}</Button>
              </StepFooter>
            )}
          </div>
        )}
      </div>

      {(step === 1 || readOnly) && plans.length > 0 && (
        <SavedPlans plans={plans} onOpen={openSaved} />
      )}
    </Drawer>
  );
}
