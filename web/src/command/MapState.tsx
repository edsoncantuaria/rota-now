/*
 * The one place that says what the map is doing, and ends it. Two independent states:
 * focus = who is drawn; follow = the camera tracks a driver. Each has its own exit.
 */
import { Play, Users, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { formatClock } from '../lib/format';
import { motionOf, motionText, useNow } from '../lib/motion';
import type { Courier } from '../lib/types';
import { Button, cx } from '../ui/base';
import { VehicleIcon } from '../ui/VehicleIcon';

export function MapState({
  courier,
  focused,
  following,
  stops,
  raised,
  onResume,
  onStopFollow,
  onShowAll,
}: {
  /** The focused or followed driver; undefined when the focused one left the fleet. */
  courier: Courier | undefined;
  focused: boolean;
  following: { paused: boolean } | null;
  /** Open stops of the focused driver. */
  stops: number;
  /** A bottom sheet is open on a phone: the bar moves up so it stays reachable. */
  raised: boolean;
  onResume: () => void;
  onStopFollow: () => void;
  onShowAll: () => void;
}) {
  const { t } = useI18n();
  const now = useNow();
  const paused = following?.paused ?? false;
  const motion = courier ? motionOf(courier, now) : null;
  const caveat = !courier
    ? t('solo.gone')
    : courier.state !== 'active'
      ? t('solo.inactive', { state: t(`access.state.${courier.state}`) })
      : !courier.position
        ? t('solo.noPosition')
        : !courier.sharing
          ? t('solo.paused')
          : motion?.kind === 'stale'
            ? t('solo.stale')
            : stops === 0
              ? t('solo.noRoute')
              : null;
  return (
    <section
      aria-label={
        !courier
          ? t('solo.gone')
          : following
            ? t('follow.title', { name: courier.name })
            : t('solo.title', { name: courier.name })
      }
      data-testid="map-state"
      data-focus={focused}
      data-follow={!!following}
      className={cx(
        'sheet ticks anim-rise absolute inset-x-2 z-30 flex flex-col gap-2 px-3 py-2',
        'md:right-4 md:left-auto md:w-[400px] xl:right-auto xl:left-1/2 xl:-ml-[260px] xl:w-[520px]',
        raised ? 'top-[120px] md:top-auto md:bottom-8' : 'bottom-7 md:bottom-8',
      )}
    >
      {following && courier && (
        <div
          className="flex flex-wrap items-center gap-x-4 gap-y-2"
          data-testid="follow-bar"
          data-paused={paused}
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
              <span
                role="status"
                className={cx('block text-xs', paused ? 'text-warn-ink' : 'text-soft')}
              >
                {t(paused ? 'follow.paused' : 'follow.active')}
              </span>
            </span>
          </span>
          <span className="text-right">
            <span
              className="block text-lg leading-tight font-bold tabular-nums"
              data-testid="follow-speed"
            >
              {motionText(motion!, t)}
            </span>
            {courier.position && (
              <span className="block text-xs text-soft">
                {t('follow.updated', { time: formatClock(courier.position.at) })}
              </span>
            )}
          </span>
          <span className="flex w-full justify-end gap-1.5">
            <Button className="max-md:!min-h-11" onClick={onStopFollow}>
              <X size={15} />
              {t('follow.stop')}
            </Button>
            {paused && (
              <Button variant="primary" className="max-md:!min-h-11" onClick={onResume}>
                <Play size={15} />
                {t('follow.resume')}
              </Button>
            )}
          </span>
        </div>
      )}
      {focused && (
        <div
          className={cx('flex items-center gap-2.5', following && 'border-t border-line pt-2')}
          data-testid="focus-bar"
        >
          <span className="min-w-0 flex-1">
            <span role="status" className="block font-semibold break-words">
              {courier ? t('solo.title', { name: courier.name }) : t('solo.gone')}
            </span>
            {courier && caveat && (
              <span className="block text-xs text-warn-ink" data-testid="focus-caveat">
                {caveat}
              </span>
            )}
          </span>
          <Button className="shrink-0 max-md:!min-h-11" onClick={onShowAll}>
            <Users size={15} />
            {t('solo.clear')}
          </Button>
        </div>
      )}
    </section>
  );
}
