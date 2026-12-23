import { Check } from 'lucide-react';
import { useI18n } from '../i18n';
import { cx } from '../ui/base';

export type Step = 1 | 2 | 3;

const STEPS = [
  [1, 'planner.step.start'],
  [2, 'planner.step.stops'],
  [3, 'planner.step.route'],
] as const;

export function Stepper({
  step,
  reachable,
  onStep,
}: {
  step: Step;
  /** Farthest step the current draft allows. */
  reachable: Step;
  onStep: (step: Step) => void;
}) {
  const { t } = useI18n();
  return (
    <nav aria-label={t('planner.steps')} className="border-b border-line px-4 py-2">
      <ol className="flex items-center gap-1">
        {STEPS.map(([id, label]) => (
          <li key={id} className="flex flex-1 items-center">
            <button
              type="button"
              disabled={id > reachable}
              aria-current={id === step ? 'step' : undefined}
              onClick={() => onStep(id)}
              className={cx(
                'flex min-h-10 w-full items-center gap-2 border-b-2 text-left text-[13px] font-semibold',
                id === step ? 'border-route text-ink' : 'border-transparent text-soft',
              )}
            >
              <span
                className={cx(
                  'num grid size-6 shrink-0 place-items-center rounded-full border text-xs',
                  id === step && 'border-route bg-route text-route-ink',
                  id < step && 'border-route text-route',
                  id > step && 'border-line',
                )}
              >
                {id < step ? <Check size={14} aria-hidden="true" /> : id}
              </span>
              <span className="truncate">{t(label)}</span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
