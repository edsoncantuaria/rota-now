import { useI18n } from '../i18n';
import { formatClock } from '../lib/format';
import type { PlanStop } from '../lib/types';
import { cx } from '../ui/base';

export function planReason(stop: PlanStop, t: ReturnType<typeof useI18n>['t']): string {
  if (!stop.feasible && stop.marginMin !== null)
    return t('planner.lateBy', { min: Math.abs(Math.round(stop.marginMin)) });
  const parts: string[] = [];
  if (stop.waitMs >= 60_000)
    parts.push(t('planner.wait', { min: Math.round(stop.waitMs / 60_000) }));
  if (stop.dueBy && stop.marginMin !== null)
    parts.push(t('planner.margin', { min: Math.round(stop.marginMin) }));
  return parts.join(' · ');
}

export function Timeline({ stops }: { stops: PlanStop[] }) {
  const { t } = useI18n();
  return (
    <ol className="stagger" data-testid="timeline">
      {stops.map((stop, index) => {
        const terminal = stop.type === 'start' || stop.type === 'end';
        const label =
          stop.type === 'start'
            ? `${t('planner.startLabel')} · ${stop.label}`
            : stop.type === 'end'
              ? `${t('planner.endLabel')}${stop.label && stop.label !== 'Retorno ao início' ? ` · ${stop.label}` : ` · ${t('planner.return')}`}`
              : stop.label;
        const note = planReason(stop, t);
        return (
          <li
            key={`${stop.id}-${index}`}
            className="relative grid grid-cols-[48px_26px_1fr] items-start gap-2 pb-3 last:pb-0"
          >
            <span className="num pt-0.5 text-[13px] font-bold">{formatClock(stop.eta)}</span>
            <span
              className={cx(
                'num z-10 grid size-6 place-items-center border-2 text-[11px] font-bold',
                stop.type === 'pickup' ? 'rounded-[3px]' : 'rounded-full',
                !stop.feasible
                  ? 'border-danger bg-danger text-danger-ink'
                  : terminal
                    ? 'border-ink bg-ink text-paper'
                    : 'border-route bg-sheet',
              )}
            >
              {stop.type === 'start' ? 'A' : stop.type === 'end' ? 'B' : index}
            </span>
            {index < stops.length - 1 && (
              <span
                aria-hidden="true"
                className="absolute top-6 bottom-0 left-[68px] w-px bg-line"
              />
            )}
            <span className="min-w-0">
              <span className="block truncate font-semibold">{label}</span>
              {stop.reference && (
                <span className="block text-xs text-soft">
                  {t('address.reference')}: {stop.reference}
                </span>
              )}
              {!terminal && (
                <span className="eyebrow">
                  {stop.type === 'pickup'
                    ? t('order.pickup')
                    : stop.type === 'dropoff'
                      ? t('order.dropoff')
                      : t('planner.single')}
                </span>
              )}
              {note && (
                <span
                  className={cx(
                    'num block text-xs',
                    stop.feasible ? 'text-soft' : 'font-bold text-danger',
                  )}
                >
                  {note}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
