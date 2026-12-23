import { useState } from 'react';
import { useI18n } from '../i18n';
import { formatClock, formatDistance, formatDuration } from '../lib/format';
import type { Courier, Order, PlanResult, Proposal, SavedPlan } from '../lib/types';
import { Button, cx, Select } from '../ui/base';
import { Section } from '../ui/overlay';
import { Timeline } from './Timeline';
import { excessOf, totalCargo } from '../../../src/domain/capacity';
import { OverCapacity } from '../ui/Capacity';

export function PlanResultView({
  result,
  loads,
  saved,
  sent,
  proposal,
  couriers,
  plans,
  busy,
  readOnly,
  onSave,
  onSend,
}: {
  result: PlanResult;
  /** Loads of the draft, to compare with the chosen driver's capacity. */
  loads: Order[];
  saved: boolean;
  sent: { courierId: string; planId: string; proposalId?: string } | null;
  /** Set when the route was proposed to a driver already out. */
  proposal: Proposal | undefined;
  couriers: Courier[];
  plans: SavedPlan[];
  busy: boolean;
  readOnly: boolean;
  onSave: () => void;
  onSend: (courierId: string) => void;
}) {
  const { t, locale } = useI18n();
  const [courierId, setCourierId] = useState('');
  const sentPlan = sent ? plans.find((p) => p.id === sent.planId) : undefined;
  const sentName = couriers.find((c) => c.id === sent?.courierId)?.name ?? '';
  const active = couriers.filter((c) => c.state === 'active');
  const chosen = active.find((c) => c.id === courierId);
  // What the driver already holds, plus the planned loads that are not theirs yet.
  const excess =
    chosen &&
    excessOf(
      totalCargo([chosen.cargo, ...loads.filter((o) => o.courier?.id !== chosen.id)]),
      chosen,
    );
  return (
    <Section title={t('planner.result')}>
      <dl className="mb-3 grid grid-cols-3 gap-2" data-testid="plan-totals">
        {[
          [t('planner.distance'), formatDistance(result.distanceM, locale)],
          [t('planner.duration'), formatDuration(result.durationS)],
          [
            t('planner.stops'),
            String(result.stops.filter((s) => s.type !== 'start' && s.type !== 'end').length),
          ],
        ].map(([term, value]) => (
          <div key={term} className="border-l border-line pl-2">
            <dt className="eyebrow">{term}</dt>
            <dd className="num text-base font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      {!result.feasible && (
        <p
          role="alert"
          className="mb-2 rounded-[3px] border border-danger p-2 font-semibold text-danger"
        >
          {t('planner.infeasible')}
        </p>
      )}
      {result.geometrySource === 'geodesic' && (
        <p className="mb-2 text-xs text-warn-ink">{t('planner.geodesic')}</p>
      )}
      <Timeline stops={result.stops} />
      {!readOnly && (
        <div className="mt-4 flex flex-col gap-2">
          <Button disabled={busy || saved} onClick={onSave}>
            {saved ? t('common.saved') : t('planner.savePlan')}
          </Button>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Select
              label={t('planner.sendTo')}
              value={courierId}
              onChange={setCourierId}
              placeholder={t('planner.chooseCourier')}
              options={active.map((c) => ({ id: c.id, label: c.name }))}
            />
            <Button
              variant="primary"
              // Sending again while the driver decides would replace the proposal unseen.
              disabled={
                busy ||
                !courierId ||
                (!!sent?.proposalId &&
                  sent.courierId === courierId &&
                  (!proposal || proposal.status === 'pending'))
              }
              onClick={() => onSend(courierId)}
            >
              {t('planner.send')}
            </Button>
          </div>
          <OverCapacity excess={excess} />
          {sent?.proposalId && (
            <p
              role="status"
              data-testid="send-state"
              data-status={proposal?.status ?? 'pending'}
              className={cx(
                'rounded-[3px] border p-2 font-semibold',
                proposal?.status === 'accepted'
                  ? 'border-route text-route'
                  : 'border-select text-select',
              )}
            >
              {!proposal || proposal.status === 'pending'
                ? t('planner.proposed', { name: sentName })
                : `${sentName}: ${t(`change.status.${proposal.status}`)}`}
            </p>
          )}
          {sent && !sent.proposalId && (
            <p
              role="status"
              data-testid="send-state"
              className={cx(
                'rounded-[3px] border p-2 font-semibold',
                sentPlan?.acknowledgedAt ? 'border-route text-route' : 'border-select text-select',
              )}
            >
              {t(sentPlan?.acknowledgedAt ? 'planner.received' : 'planner.sent', {
                name: sentName,
              })}
            </p>
          )}
        </div>
      )}
    </Section>
  );
}

export function SavedPlans({
  plans,
  onOpen,
}: {
  plans: SavedPlan[];
  onOpen: (id: string) => void;
}) {
  const { t, locale } = useI18n();
  return (
    <Section title={t('planner.saved')}>
      <ul className="stagger divide-y divide-line">
        {plans.slice(0, 8).map((plan) => (
          <li key={plan.id}>
            <button
              type="button"
              className="flex min-h-11 w-full items-center justify-between gap-2 text-left hover:bg-wash"
              onClick={() => onOpen(plan.id)}
            >
              <span className="num text-xs">
                {formatClock(plan.departureAt)} · {formatDistance(plan.distanceM, locale)} ·{' '}
                {formatDuration(plan.durationS)}
              </span>
              <span className={cx('eyebrow', plan.status === 'acknowledged' && '!text-route')}>
                {t(`planner.${plan.status}`)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
}
