import { Pause, Play } from 'lucide';
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { formatClock, formatDistance, formatDuration } from '../lib/format';
import type { Replay } from '../lib/types';
import { Button, CloseButton, Segmented } from '../ui/base';
import { StateIcon } from '../ui/StateIcon';

export function ReplayBar({
  replay,
  at,
  onTime,
  onClose,
}: {
  replay: Replay;
  at: number;
  onTime: (at: number) => void;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<'1' | '4' | '16'>('4');
  const start = replay.totals.startAt ?? 0;
  const end = replay.totals.endAt ?? 0;

  useEffect(() => {
    if (!playing) return;
    let current = at >= end ? start : at;
    // 1× replays one recorded minute per second.
    const timer = window.setInterval(() => {
      current = Math.min(end, current + 6000 * Number(speed));
      onTime(current);
      if (current >= end) setPlaying(false);
    }, 100);
    return () => window.clearInterval(timer);
  }, [playing, speed, start, end]);

  return (
    <section
      aria-label={t('replay.title')}
      data-testid="replay"
      className="sheet ticks anim-rise absolute inset-x-2 bottom-2 z-30 !bg-sheet p-3 md:inset-x-auto md:bottom-9 md:left-1/2 md:w-[640px] md:-translate-x-1/2"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="truncate font-bold">
          {t('replay.title')} · <span className="font-normal text-soft">{replay.planName}</span>
        </h2>
        <CloseButton onClick={onClose} />
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
        <span className="flex items-center gap-2">
          <i
            aria-hidden="true"
            className="inline-block w-6 border-t-[3px] border-dashed border-select"
          />
          {t('replay.planned')}{' '}
          <b className="num">
            {formatDistance(replay.totals.plannedDistanceM, locale)} ·{' '}
            {formatDuration(replay.totals.plannedDurationS)}
          </b>
        </span>
        <span className="flex items-center gap-2">
          <i aria-hidden="true" className="inline-block w-6 border-t-[3px] border-route" />
          {t('replay.traveled')}{' '}
          <b className="num">
            {formatDistance(replay.totals.traveledDistanceM, locale)} ·{' '}
            {formatDuration(replay.totals.traveledDurationS)}
          </b>
        </span>
      </div>
      {replay.trail.length < 2 ? (
        <p className="mt-2 text-soft">{t('replay.noTrail')}</p>
      ) : (
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <Button
            onClick={() => setPlaying((v) => !v)}
            aria-label={playing ? t('replay.pause') : t('replay.play')}
          >
            <StateIcon icon={playing ? Pause : Play} />
          </Button>
          <input
            type="range"
            className="scrub min-w-40 flex-1"
            aria-label={t('replay.position')}
            aria-valuetext={formatClock(at)}
            min={start}
            max={end}
            step={1000}
            value={at}
            onChange={(e) => {
              setPlaying(false);
              onTime(Number(e.target.value));
            }}
          />
          <output className="num text-sm font-bold">{formatClock(at)}</output>
          <Segmented
            label={t('replay.speed')}
            value={speed}
            onChange={setSpeed}
            options={[
              { id: '1', label: '1×' },
              { id: '4', label: '4×' },
              { id: '16', label: '16×' },
            ]}
          />
        </div>
      )}
    </section>
  );
}
