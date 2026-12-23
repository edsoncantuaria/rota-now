import { Check } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { isKey, useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { useConfig } from '../lib/config';
import { formatClock, initials } from '../lib/format';
import type { LngLat } from '../lib/geo';
import { useLive } from '../lib/live';
import type { LatLng, Tracking } from '../lib/types';
import { VehicleIcon } from '../ui/VehicleIcon';
import { MapView } from '../map/MapView';
import { Button, cx, LanguagePicker, Logo, ThemeToggle } from '../ui/base';

export default function Track({ token }: { token: string }) {
  const { t } = useI18n();
  const config = useConfig();
  const [snapshot, setSnapshot] = useState<Tracking | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'invalid' | 'offline'>('loading');
  const [path, setPath] = useState<LngLat[]>([]);

  const load = useCallback(() => {
    api<Tracking>(`/api/track/${encodeURIComponent(token)}`).then(
      (next) => {
        setSnapshot(next);
        setState('ok');
      },
      (error) =>
        setState(error instanceof ApiError && error.status === 404 ? 'invalid' : 'offline'),
    );
  }, [token]);

  useEffect(load, [load]);

  const closed = !!snapshot && ['delivered', 'failed', 'canceled'].includes(snapshot.status);
  const live = useLive(
    state === 'ok' && !closed ? `/api/track/${encodeURIComponent(token)}/live` : null,
    (event) => {
      if (event.type === 'tracking') setSnapshot(event.snapshot as unknown as Tracking);
    },
    load,
  );

  const routeKey = snapshot
    ? `${snapshot.status}:${snapshot.position?.lat.toFixed(3)}:${snapshot.position?.lng.toFixed(3)}`
    : '';
  useEffect(() => {
    if (!routeKey) return;
    api<{ route: { geometry: { coordinates: LngLat[] } } | null }>(
      `/api/track/${encodeURIComponent(token)}/route`,
    ).then(
      (res) => setPath(res.route?.geometry.coordinates ?? []),
      () => undefined,
    );
  }, [routeKey]);

  const points = useMemo<LatLng[]>(() => {
    if (!snapshot) return [];
    return [
      snapshot.destination,
      ...(snapshot.position ? [snapshot.position] : []),
      ...(!closed && snapshot.pickup ? [snapshot.pickup] : []),
    ];
  }, [snapshot, closed]);

  const header = (
    <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-2">
      <Logo />
      <div className="flex items-center">
        <LanguagePicker />
        <ThemeToggle />
      </div>
    </header>
  );

  if (state !== 'ok' || !snapshot)
    return (
      <div className="flex min-h-dvh flex-col">
        {header}
        <main className="m-auto max-w-sm p-6 text-center">
          {state === 'loading' && <p className="text-soft">{t('common.loading')}</p>}
          {state === 'invalid' && (
            <div data-testid="invalid-link">
              <p className="num mb-3 text-5xl font-bold text-soft" aria-hidden="true">
                404
              </p>
              <h1 className="text-2xl font-bold">{t('track.invalidTitle')}</h1>
              <p className="mt-2 text-soft">{t('track.invalidText')}</p>
            </div>
          )}
          {state === 'offline' && (
            <>
              <p role="alert" className="mb-3">
                {t('error.network')}
              </p>
              <Button onClick={load}>{t('common.retry')}</Button>
            </>
          )}
        </main>
      </div>
    );

  const good = snapshot.status === 'delivered';
  const bad = snapshot.status === 'failed' || snapshot.status === 'canceled';

  return (
    <div className="flex min-h-dvh flex-col md:h-dvh">
      {header}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row-reverse">
        <div className="relative h-[44dvh] shrink-0 md:h-auto md:flex-1">
          {!closed && !snapshot.liveTracking && (
            <p
              role="status"
              data-testid="track-not-live"
              className="sheet absolute inset-x-3 top-3 z-10 !bg-sheet px-3 py-2 text-[13px] md:right-auto md:max-w-sm"
            >
              {t('track.notLive')}
            </p>
          )}
          <MapView
            config={config}
            fit={points}
            fitKey={`${snapshot.status}:${snapshot.position ? 'on' : 'off'}`}
            padding={{ top: 60, right: 60, bottom: 60, left: 60 }}
            lines={
              path.length > 1 ? [{ id: 'way', color: '#0a7b5a', coordinates: path, width: 5 }] : []
            }
            pins={[
              {
                id: 'dest',
                text: good ? '' : 'B',
                ...(good ? { icon: 'check' as const } : {}),
                label: snapshot.destination.address,
                ...snapshot.destination,
              },
            ]}
            couriers={
              snapshot.position && snapshot.courier
                ? [
                    {
                      id: 'courier',
                      name: snapshot.courier.name,
                      initials: initials(snapshot.courier.name),
                      vehicle: snapshot.courier.vehicle,
                      color: '#0a7b5a',
                      ...snapshot.position,
                    },
                  ]
                : []
            }
          />
        </div>
        <main className="min-h-0 overflow-y-auto border-line bg-sheet md:w-[420px] md:border-r">
          <section className="anim-rise border-b border-line px-5 py-4" aria-live="polite">
            <p className="eyebrow">
              <span className="num">{snapshot.label}</span> ·{' '}
              {t('track.hello', { name: snapshot.customer })}
            </p>
            <h1
              key={snapshot.status}
              className={cx(
                'anim-rise mt-1 text-[28px] leading-tight font-bold',
                good && 'text-route',
                bad && 'text-danger',
              )}
              data-testid="track-headline"
            >
              {t(`track.head.${snapshot.status}`)}
            </h1>
            {!closed && !snapshot.liveTracking && snapshot.window && (
              <div className="mt-3" data-testid="track-window">
                <p className="eyebrow">{t('track.window')}</p>
                <p className="num text-3xl leading-none font-bold">
                  {formatClock(snapshot.window.from)} – {formatClock(snapshot.window.to)}
                </p>
                <p className="mt-1 text-xs text-soft">{t('track.windowEstimate')}</p>
              </div>
            )}
            {!closed && snapshot.etaAt && (
              <div className="mt-3 flex items-end gap-3">
                <div>
                  <p className="eyebrow">{t('track.eta')}</p>
                  <p className="num text-4xl leading-none font-bold" data-testid="eta">
                    {formatClock(snapshot.etaAt)}
                  </p>
                </div>
                <p className="num text-soft">{t('track.minutes', { min: snapshot.etaMin ?? 0 })}</p>
              </div>
            )}
            {!closed && snapshot.stopsAway !== null && (
              <p className="mt-2 font-semibold" data-testid="stops-away">
                {snapshot.stopsAway <= 1
                  ? t('track.nextStop')
                  : t('track.stopsAway', { n: snapshot.stopsAway })}
              </p>
            )}
            {good && snapshot.receivedBy && (
              <p className="mt-2">{t('track.receivedBy', { name: snapshot.receivedBy })}</p>
            )}
            {closed && <p className="mt-2 text-soft">{t('track.closedText')}</p>}
            {!closed && live !== 'live' && (
              <p className="mt-2 text-xs text-warn-ink">{t(`live.${live}`)}…</p>
            )}
          </section>
          {snapshot.deliveryCode && (
            <section className="ticks mx-5 my-4 border border-line p-3">
              <p className="eyebrow">{t('track.code')}</p>
              <p className="num text-3xl font-bold tracking-[0.35em]" data-testid="track-code">
                {snapshot.deliveryCode}
              </p>
              <p className="text-xs text-soft">{t('track.codeHint')}</p>
            </section>
          )}
          <section className="border-t border-line px-5 py-3">
            {snapshot.courier && (
              <div className="mb-3 flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-full border border-line">
                  <VehicleIcon vehicle={snapshot.courier.vehicle} />
                </span>
                <div>
                  <p className="font-semibold">{snapshot.courier.name}</p>
                  <p className="text-xs text-soft">{t(`vehicle.${snapshot.courier.vehicle}`)}</p>
                </div>
              </div>
            )}
            <p className="eyebrow">{t('track.destination')}</p>
            <p>{snapshot.destination.address}</p>
          </section>
          <section className="border-t border-line px-5 py-4">
            <h2 className="eyebrow mb-2">{t('order.timeline')}</h2>
            <ol className="stagger" data-testid="track-timeline">
              {[...snapshot.timeline].reverse().map((event, index) => (
                <li
                  key={`${event.type}-${event.at}-${index}`}
                  className="flex items-center gap-3 py-1"
                >
                  <span
                    aria-hidden="true"
                    className={cx(
                      'grid size-5 place-items-center rounded-full border',
                      index === 0 ? 'border-route bg-route text-route-ink' : 'border-line',
                    )}
                  >
                    {index === 0 && <Check size={12} />}
                  </span>
                  <span className="num text-xs text-soft">{formatClock(event.at)}</span>
                  <span className={cx(index === 0 && 'font-semibold')}>
                    {isKey(`event.${event.type}`)
                      ? t(`event.${event.type}` as 'event.created')
                      : event.type}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </main>
      </div>
    </div>
  );
}
