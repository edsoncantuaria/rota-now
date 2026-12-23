import { ChevronDown, ChevronUp } from 'lucide';
import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n, type Key } from '../i18n';
import { api } from '../lib/api';
import { useStoredFlag } from '../lib/prefs';
import { Button, cx } from '../ui/base';
import { StateIcon } from '../ui/StateIcon';

interface Place {
  origin: string;
}

/** Three steps to a first delivery run; folds itself away once all are done. */
export function Checklist({
  tick,
  paired,
  planned,
  onPlace,
  onCourier,
  onPlan,
}: {
  tick: number;
  paired: boolean;
  planned: boolean;
  onPlace: () => void;
  onCourier: () => void;
  onPlan: () => void;
}) {
  const { t } = useI18n();
  const [placed, setPlaced] = useState<boolean | null>(null);
  const wide = window.innerWidth >= 1280;
  const [folded, setFolded] = useStoredFlag('rotanow.checklist.folded', !wide);

  useEffect(() => {
    if (placed) return;
    // The starter places of a new account do not count: they are not the business's own.
    api<{ stores: Place[] }>('/api/stores').then(
      (res) => setPlaced(res.stores.some((s) => s.origin !== 'starter')),
      () => undefined,
    );
  }, [tick, placed]);

  if (placed === null) return null;
  const steps: { key: Key; done: boolean; action: () => void }[] = [
    { key: 'setup.place', done: placed, action: onPlace },
    { key: 'setup.courier', done: paired, action: onCourier },
    { key: 'setup.plan', done: planned, action: onPlan },
  ];
  const done = steps.filter((s) => s.done).length;
  const complete = done === steps.length;
  const open = !folded && !complete;

  return (
    <aside
      aria-label={t('setup.title')}
      data-testid="checklist"
      className="sheet absolute right-4 bottom-8 z-10 hidden w-72 !bg-sheet md:block"
    >
      <button
        type="button"
        aria-expanded={open}
        disabled={complete}
        className="flex min-h-10 w-full items-center justify-between gap-2 px-3 text-left"
        onClick={() => setFolded(!folded)}
      >
        <span className="font-semibold">
          {t(complete ? 'setup.done' : 'setup.title')}
          <span className="num ml-2 text-xs text-soft">
            {done}/{steps.length}
          </span>
        </span>
        {!complete && <StateIcon icon={open ? ChevronDown : ChevronUp} />}
      </button>
      {open && (
        <ol className="stagger border-t border-line p-2">
          {steps.map((step, index) => (
            <li key={step.key} className="flex items-center gap-2 py-1">
              <span
                aria-hidden="true"
                className={cx(
                  'num grid size-5 shrink-0 place-items-center rounded-[3px] border text-[11px]',
                  step.done ? 'border-route bg-route text-route-ink' : 'border-line',
                )}
              >
                {step.done ? <Check size={12} /> : index + 1}
              </span>
              <span className={cx('min-w-0 flex-1 text-[13px]', step.done && 'text-soft')}>
                {t(step.key)}
                {step.done && <span className="sr-only"> ({t('setup.stepDone')})</span>}
              </span>
              {!step.done && (
                <Button className="!min-h-8 !px-2" onClick={step.action}>
                  {t('common.open')}
                </Button>
              )}
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}
