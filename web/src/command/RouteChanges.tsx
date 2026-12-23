/* Route changes waiting for a driver, and how the previous ones ended. */
import {
  Ban,
  CircleCheck,
  CircleX,
  Clock,
  Replace,
  TimerOff,
  TriangleAlert,
  ArrowRight,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useI18n, type Key } from '../i18n';
import { api } from '../lib/api';
import { formatClock, formatDistance, formatDuration } from '../lib/format';
import type { Proposal, ProposalStatus } from '../lib/types';
import { Button, cx } from '../ui/base';
import { Section, useFeedback } from '../ui/overlay';

const STATUS_ICON: Record<ProposalStatus, [LucideIcon, string]> = {
  pending: [Clock, 'text-select'],
  accepted: [CircleCheck, 'text-route'],
  declined: [CircleX, 'text-danger'],
  expired: [TimerOff, 'text-warn-ink'],
  canceled: [Ban, 'text-soft'],
  replaced: [Replace, 'text-soft'],
  stale: [TriangleAlert, 'text-warn-ink'],
};

/** A reply that says the change now waits for the driver. */
export interface ChangeReply {
  pending?: boolean;
  proposal?: Proposal;
  held?: number;
  skipped?: number;
}

/** Tells the dispatcher when an action became a proposal instead of happening at once. */
export function useChangeNotice() {
  const { t } = useI18n();
  const { toast } = useFeedback();
  return (reply: ChangeReply): boolean => {
    if (!reply.pending || !reply.proposal) return false;
    toast(t('change.sent', { name: reply.proposal.courierName }));
    return true;
  };
}

/**
 * A driver holds one proposal at a time, so a new one takes the place of what is waiting.
 * Read from the server right before acting; with nothing pending there is no extra step.
 */
export function useReplaceGuard() {
  const { t } = useI18n();
  const { confirm } = useFeedback();
  const waiting = async (courierIds: (string | null | undefined)[]) => {
    const { proposals } = await api<{ proposals: Proposal[] }>('/api/proposals');
    return proposals.find((p) => p.status === 'pending' && courierIds.includes(p.courierId));
  };
  const allow = async (courierIds: (string | null | undefined)[]): Promise<boolean> => {
    const found = await waiting(courierIds);
    if (!found) return true;
    return confirm({
      title: t('change.replaceTitle'),
      text: t('change.replaceText', { name: found.courierName }),
      confirm: t('change.replaceConfirm'),
    });
  };
  return { waiting, allow };
}

export function proposalTitle(proposal: Proposal, t: ReturnType<typeof useI18n>['t']): string {
  const { outcome, orderLabel } = proposal.summary;
  const kind = proposal.kind === 'remove_order' ? (outcome ?? 'canceled') : proposal.kind;
  return t(`change.kind.${kind}` as Key, { label: orderLabel ?? '' });
}

const signed = (value: number, text: string): string => `${value < 0 ? '−' : '+'}${text}`;

function ChangeCard({
  proposal,
  readOnly,
  onChanged,
}: {
  proposal: Proposal;
  readOnly: boolean;
  onChanged: () => void;
}) {
  const { t, locale, errorText } = useI18n();
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const { summary, status } = proposal;
  const pending = status === 'pending';
  const [StatusIcon, statusTone] = STATUS_ICON[status];
  const added = summary.stops.filter((s) => s.change === 'added').map((s) => s.label);
  const removed = summary.removed.map((s) => s.label);
  const moved = summary.stops.filter((s) => s.change === 'moved').length;
  const withdraw = async () => {
    setBusy(true);
    try {
      await api(`/api/proposals/${proposal.id}/cancel`, { method: 'POST' });
      toast(t('change.withdrawn'));
    } catch (error) {
      toast(errorText(error), 'bad');
    } finally {
      setBusy(false);
      onChanged();
    }
  };
  return (
    <li
      data-testid="route-change"
      data-status={status}
      className={cx(
        'rounded-[6px] border p-2.5',
        pending
          ? 'border-select'
          : status === 'declined' || status === 'stale'
            ? 'border-warn/60'
            : 'border-line',
      )}
    >
      <p className="font-semibold">{proposalTitle(proposal, t)}</p>
      <p
        key={status}
        className={cx('anim-pop text-xs font-semibold', pending ? 'text-select' : 'text-soft')}
      >
        <StatusIcon size={14} aria-hidden="true" className={cx('mr-1 inline', statusTone)} />
        {t(`change.status.${status}`)}
        {pending && ` · ${t('change.expires', { time: formatClock(proposal.expiresAt) })}`}
        {!pending &&
          proposal.respondedAt !== null &&
          ` · ${t('change.answered', { time: formatClock(proposal.respondedAt) })}`}
      </p>
      {status === 'declined' && (proposal.reason || proposal.note) && (
        <p className="text-[13px]">
          {[proposal.reason ? t(`change.reason.${proposal.reason}` as Key) : '', proposal.note]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      {pending && (
        <ul className="mt-1 text-xs text-soft">
          {added.length > 0 && <li>{t('change.adds', { list: added.join(', ') })}</li>}
          {removed.length > 0 && <li>{t('change.removes', { list: removed.join(', ') })}</li>}
          {moved > 0 && <li>{t('change.moves', { n: moved })}</li>}
          {summary.distanceDeltaM !== null && summary.durationDeltaS !== null && (
            <li className="num">
              {t('change.impact', {
                distance: signed(
                  summary.distanceDeltaM,
                  formatDistance(Math.abs(summary.distanceDeltaM), locale),
                ),
                duration: signed(
                  summary.durationDeltaS,
                  formatDuration(Math.abs(summary.durationDeltaS)),
                ),
              })}
              {summary.estimate === 'straight' && ` (${t('change.straight')})`}
            </li>
          )}
        </ul>
      )}
      <p className="num mt-1 text-[11px] text-soft">
        {t('change.proposed', {
          name: proposal.proposedByName,
          time: formatClock(proposal.createdAt),
        })}
        {proposal.courierName && (
          <>
            <ArrowRight size={12} aria-hidden="true" className="mx-1 inline" />
            {proposal.courierName}
          </>
        )}
      </p>
      {status !== 'accepted' && !pending && (
        <p className="text-[11px] text-soft">{t('change.kept')}</p>
      )}
      {pending && !readOnly && (
        <Button className="mt-2" disabled={busy} onClick={() => void withdraw()}>
          {t('change.withdraw')}
        </Button>
      )}
    </li>
  );
}

export function RouteChanges({
  proposals,
  readOnly,
  onChanged,
}: {
  proposals: Proposal[];
  readOnly: boolean;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  if (proposals.length === 0) return null;
  return (
    <Section title={t('change.title')}>
      <ul className="stagger flex flex-col gap-2">
        {proposals.slice(0, 4).map((proposal) => (
          <ChangeCard
            key={proposal.id}
            proposal={proposal}
            readOnly={readOnly}
            onChanged={onChanged}
          />
        ))}
      </ul>
    </Section>
  );
}
