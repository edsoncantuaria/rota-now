/* The one place to see and end a follow: it stays on screen while the map tracks a driver. */
import { Maximize, Play, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { formatClock } from '../lib/format';
import { motionOf, motionText, useNow } from '../lib/motion';
import type { Courier } from '../lib/types';
import { Button, cx } from '../ui/base';
import { VehicleIcon } from '../ui/VehicleIcon';

export function FollowBar({
  courier,
  paused,
  onResume,
  onStop,
  onOverview,
}: {
  courier: Courier;
  paused: boolean;
  onResume: () => void;
  onStop: () => void;
  onOverview: () => void;
}) {
  const { t } = useI18n();
  const now = useNow();
  return (
    <section
      aria-label={t('follow.title', { name: courier.name })}
      data-testid="follow-bar"
      data-paused={paused}
      className="sheet ticks anim-rise absolute inset-x-2 bottom-7 z-30 flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 md:inset-x-auto md:bottom-8 md:left-1/2 md:-ml-[260px] md:w-[520px]"
    >
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        <span
          className={cx(
            'grid size-10 shrink-0 place-items-center rounded-full border-2',
            paused ? 'border-dashed border-warn text-warn-ink' : 'border-route text-route',
          )}
        >
          <VehicleIcon vehicle={courier.vehicle} />
        </span>
        <span className="min-w-0">
          <span className="block truncate font-semibold">{courier.name}</span>
          <span role="status" className={cx('block text-xs', paused ? 'text-warn-ink' : 'text-soft')}>
            {t(paused ? 'follow.paused' : 'follow.active')}
          </span>
        </span>
      </span>
      <span className="text-right">
        <span className="block text-lg leading-tight font-bold tabular-nums" data-testid="follow-speed">
          {motionText(motionOf(courier, now), t)}
        </span>
        {courier.position && (
          <span className="block text-xs text-soft">
            {t('follow.updated', { time: formatClock(courier.position.at) })}
          </span>
        )}
      </span>
      <span className="flex w-full justify-end gap-1.5">
        <Button variant="quiet" onClick={onOverview}>
          <Maximize size={15} />
          {t('follow.overview')}
        </Button>
        <Button variant={paused ? 'quiet' : 'outline'} onClick={onStop}>
          <X size={15} />
          {t('follow.stop')}
        </Button>
        {paused && (
          <Button variant="primary" onClick={onResume}>
            <Play size={15} />
            {t('follow.resume')}
          </Button>
        )}
      </span>
    </section>
  );
}
