import { useEffect, useMemo, useState } from 'react';
import routes from '../demo/routes.json';
import { useI18n } from '../i18n';
import { useConfig } from '../lib/config';
import { formatDistance, formatDuration } from '../lib/format';
import { pointAlong, type LngLat } from '../lib/geo';
import { MapView, type MapCourier, type MapStop } from '../map/MapView';
import { Button, cx } from '../ui/base';
import { StatusTag } from '../ui/overlay';

const line = (value: number[][]) => value as LngLat[];
const OTHERS = [
  {
    id: 'marta',
    name: 'Marta Quintela',
    initials: 'MQ',
    color: '#1d4ed8',
    path: line(routes.marta.coordinates),
  },
  {
    id: 'iara',
    name: 'Iara Monteclaro',
    initials: 'IM',
    color: '#6d28d9',
    path: line(routes.iara.coordinates),
  },
];
const STATUS = ['en_route_dropoff', 'picked_up', 'assigned', 'late'] as const;

/** The Command Center with sample data: same map component, real Rio street geometry. */
export function Demo() {
  const { t, locale } = useI18n();
  const config = useConfig();
  const [optimized, setOptimized] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [clock, setClock] = useState(0.12);

  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => setClock((v) => (v + 0.012) % 1), 1200);
    return () => window.clearInterval(timer);
  }, []);

  const run = optimized ? routes.optimized : routes.before;
  const sequence = run.order.map((i) => routes.stops[i]!);
  const main = useMemo(() => line(run.coordinates), [run]);

  const stops: MapStop[] = sequence.map((stop, index) => ({
    id: stop.label,
    label: t('map.stop', { n: index + 1, label: `${stop.label} · ${stop.customer}` }),
    text: String(index + 1),
    kind: 'dropoff',
    color: '#0a7b5a',
    selected: selected === stop.label,
    alert: stop.label === 'R-2044' ? 'late' : undefined,
    lat: stop.lat,
    lng: stop.lng,
  }));
  const couriers: MapCourier[] = [
    {
      id: 'davi',
      name: 'Davi Arantes',
      initials: 'DA',
      vehicle: 'moto',
      color: '#0a7b5a',
      ...pointAlong(main, clock),
    },
    ...OTHERS.map((c, i) => ({
      id: c.id,
      name: c.name,
      initials: c.initials,
      color: c.color,
      ...pointAlong(c.path, (clock + 0.3 * (i + 1)) % 1),
    })),
  ];
  const current = routes.stops.find((s) => s.label === selected);

  return (
    <figure className="ticks border border-line bg-sheet" data-testid="demo">
      <div className="relative h-[520px] overflow-hidden md:h-[600px]">
        <MapView
          config={config}
          stops={stops}
          couriers={couriers}
          lines={[
            ...OTHERS.map((c) => ({ id: c.id, color: c.color, coordinates: c.path, width: 3 })),
            { id: 'davi', color: '#0a7b5a', coordinates: main, width: 5 },
          ]}
          fit={[
            ...routes.stops,
            ...OTHERS.flatMap((c) =>
              c.path.filter((_, i) => i % 40 === 0).map(([lng, lat]) => ({ lat, lng })),
            ),
          ]}
          fitKey="demo"
          padding={{ top: 40, right: 50, bottom: 40, left: window.innerWidth > 900 ? 340 : 40 }}
          onStop={setSelected}
        />
        <div className="sheet absolute inset-x-2 bottom-8 z-10 md:inset-x-auto md:top-3 md:bottom-auto md:left-3 md:w-72">
          <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
            <span className="font-semibold">Davi Arantes</span>
            <span className="num text-xs text-soft">
              {formatDistance(run.distanceM, locale)} · {formatDuration(run.durationS)}
            </span>
          </div>
          <ol className="hidden divide-y divide-line md:block">
            {sequence.map((stop, index) => (
              <li key={stop.label}>
                <button
                  type="button"
                  aria-pressed={selected === stop.label}
                  onClick={() => setSelected((v) => (v === stop.label ? null : stop.label))}
                  className={cx(
                    'flex min-h-11 w-full items-center gap-2.5 px-3 text-left hover:bg-wash',
                    selected === stop.label && 'bg-wash',
                  )}
                >
                  <span className="num grid size-6 shrink-0 place-items-center rounded-full bg-route text-[11px] font-bold text-route-ink">
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold">
                      {stop.customer}
                    </span>
                    <span className="block truncate text-[11px] text-soft">{stop.address}</span>
                  </span>
                  <StatusTag status={STATUS[routes.stops.indexOf(stop)]!} />
                </button>
              </li>
            ))}
          </ol>
          {current && (
            <p className="border-t border-line px-3 py-2 text-xs" aria-live="polite">
              <span className="num mr-1 font-bold">{current.label}</span>
              {current.customer} · {current.address}
            </p>
          )}
          <div className="flex items-center justify-between gap-2 border-t border-line p-2">
            <Button
              variant={optimized ? 'outline' : 'primary'}
              aria-pressed={optimized}
              onClick={() => setOptimized((v) => !v)}
            >
              {t(optimized ? 'landing.demoReset' : 'landing.demoOptimize')}
            </Button>
            {optimized && (
              <span className="num text-xs font-bold text-route" data-testid="demo-saved">
                {t('landing.demoSaved', {
                  km: formatDistance(routes.before.distanceM - routes.optimized.distanceM, locale),
                })}
              </span>
            )}
          </div>
        </div>
      </div>
      <figcaption className="eyebrow border-t border-line px-3 py-2">
        {t('landing.demoCaption')}
      </figcaption>
    </figure>
  );
}
