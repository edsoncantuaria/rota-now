import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isKey, useI18n } from '../i18n';
import { api } from '../lib/api';
import { formatClock, formatDistance } from '../lib/format';
import type { LatLng, Vehicle } from '../lib/types';
import { Button, CopyButton, cx } from '../ui/base';
import { useFeedback } from '../ui/overlay';
import { FAST_COLOR, SAFE_COLOR } from './bands';
import { BuzzCard } from './BuzzCard';
import { CameraNotice, RouteAlert, SourceStatus } from './RouteNotices';
import type { RiskRoute, RouteLabel, RouteOption } from './types';
import { ZoneList } from './ZoneList';

export interface CompareStop extends LatLng {
  label?: string | undefined;
}

const MAX_STOPS = 25;
const SAFE_LABELS = {
  safe: 'risk.safe',
  lowest_estimated: 'risk.lowest',
  no_data: 'risk.noData',
} as const satisfies Record<RouteLabel, string>;
/** Said by the alert and the camera block, not repeated in the warning list. */
const SHOWN_ELSEWHERE = [
  'no_risk_coverage',
  'partial_risk_coverage',
  'live_data_truncated',
  'speed_camera_nearby',
];
const minutes = (seconds: number) => Math.round(seconds / 60);

/** Fastest route against the safest one for the same stops, with the evidence behind it. */
export function RouteCompare({
  stops,
  vehicle,
  readOnly,
  result,
  onResult,
  auto = false,
}: {
  stops: CompareStop[];
  vehicle: Vehicle;
  readOnly: boolean;
  result: RiskRoute | null;
  onResult: (result: RiskRoute | null) => void;
  /** Compares as soon as the stops are known. */
  auto?: boolean;
}) {
  const { t, locale, errorText } = useI18n();
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [approved, setApproved] = useState(false);
  const signature = `${vehicle}|${stops.map((s) => `${s.lat},${s.lng}`).join(';')}`;

  useEffect(() => {
    onResult(null);
    setProblem('');
    if (auto && stops.length >= 2 && stops.length <= MAX_STOPS) void compare();
    return () => onResult(null);
  }, [signature]);

  const compare = async () => {
    setBusy(true);
    setProblem('');
    setApproved(false);
    try {
      const body = {
        vehicle,
        stops: stops.map(({ lat, lng, label }) => ({
          lat,
          lng,
          ...(label ? { label: label.slice(0, 120) } : {}),
        })),
      };
      onResult(await api<RiskRoute>('/api/routes/risk', { body }));
    } catch (error) {
      onResult(null);
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    if (!result) return;
    try {
      await api(`/api/risk/audit/${result.audit_key}/approve`, { method: 'POST' });
      setApproved(true);
    } catch (error) {
      toast(errorText(error), 'bad');
    }
  };

  const km = (m: number) => formatDistance(m, locale);
  // The alert already explains a limited engine.
  const hidden = result?.label === 'safe' ? [] : ['engine_alternatives_only'];
  const warnings =
    result?.warnings.filter((code) => ![...SHOWN_ELSEWHERE, ...hidden].includes(code)) ?? [];
  const destination = stops.at(-1);
  const sameRoute = result?.delta.distance_m === 0 && result.delta.duration_s === 0;

  return (
    <div className="flex flex-col gap-2.5" data-testid="route-compare">
      <Button
        disabled={busy || stops.length < 2 || stops.length > MAX_STOPS}
        onClick={compare}
        data-testid="compare-routes"
      >
        <ShieldCheck size={16} />
        {busy ? t('risk.comparing') : t('risk.compare')}
      </Button>
      {stops.length > MAX_STOPS && (
        <p className="text-xs text-soft">{t('risk.tooManyStops', { n: MAX_STOPS })}</p>
      )}
      {problem && (
        <p role="alert" className="text-[13px] text-danger">
          {problem}
        </p>
      )}
      {result && (
        <>
          <RouteAlert result={result} />
          {result.destino_em_zona_critica && (
            <div
              role="alert"
              data-testid="critical-destination"
              className="rounded-[3px] border border-danger p-2.5 text-[13px]"
            >
              <p className="flex items-center gap-1.5 font-semibold text-danger">
                <ShieldAlert size={16} aria-hidden="true" />
                {t('risk.criticalStop')}
              </p>
              {result.safe_pickup_suggestion && (
                <p className="mt-1">
                  {t('risk.safePoint')}{' '}
                  <span className="num">
                    {result.safe_pickup_suggestion.lat.toFixed(5)},{' '}
                    {result.safe_pickup_suggestion.lng.toFixed(5)}
                  </span>
                </p>
              )}
              {approved ? (
                <p className="mt-1.5 font-semibold text-route">{t('risk.approved')}</p>
              ) : (
                !readOnly && (
                  <Button className="mt-2" onClick={approve}>
                    {t('risk.approve')}
                  </Button>
                )
              )}
            </div>
          )}
          <table className="w-full table-fixed text-[13px]">
            <caption className="sr-only">{t('risk.compare')}</caption>
            <thead>
              <tr className="border-b border-line text-left">
                <th className="w-[40%] py-1.5 font-normal text-soft" scope="col">
                  <span className="sr-only">{t('risk.measure')}</span>
                </th>
                <Head color={SAFE_COLOR} label={t(SAFE_LABELS[result.label])} />
                <Head color={FAST_COLOR} label={t('risk.fast')} />
              </tr>
            </thead>
            <tbody className="num">
              <Row
                label={t('risk.timeTraffic')}
                options={[result.safe, result.fast]}
                show={(o) => `${minutes(o.duration_traffic_s)} min`}
              />
              <Row
                label={t('risk.arrival')}
                options={[result.safe, result.fast]}
                show={(o) => formatClock(o.eta)}
              />
              <Row
                label={t('planner.distance')}
                options={[result.safe, result.fast]}
                show={(o) => km(o.distance_m)}
              />
              <Row
                label={t('risk.maxScore')}
                options={[result.safe, result.fast]}
                show={(o) => o.risk_score_max.toFixed(2)}
              />
              <Row
                label={t('risk.exposure')}
                options={[result.safe, result.fast]}
                show={(o) => km(o.risk_exposure_m)}
              />
            </tbody>
          </table>
          {sameRoute && <p className="text-xs text-soft">{t('risk.same')}</p>}
          <ZoneList
            title={t('risk.avoided')}
            zones={result.zones.filter(
              (z) => z.crossed_by?.includes('fast') && !z.crossed_by.includes('safe'),
            )}
            empty={t('risk.avoidedNone')}
          />
          <ZoneList
            title={t('risk.stillCrossed')}
            zones={result.zones.filter((z) => z.crossed_by?.includes('safe'))}
          />
          {warnings.length > 0 && (
            <ul className="rounded-[3px] border border-warn p-2 text-xs text-warn-ink">
              {warnings.map((code) => (
                <li key={code}>{warningText(code, t)}</li>
              ))}
            </ul>
          )}
          <CameraNotice result={result} />
          <SourceStatus result={result} />
          <p className="text-xs font-semibold" data-testid="route-heuristic">
            {t('risk.heuristic')}
          </p>
          <p className="text-xs text-soft">
            {t('risk.trafficEstimate')} · {t('risk.engine', { engine: result.engine })}
            {result.degraded && ` · ${t('risk.degraded')}`}
          </p>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="min-w-0 truncate text-soft">
              {t('risk.audit')} <span className="num">{result.audit_key}</span>
            </span>
            <CopyButton value={result.audit_key} label={t('common.copy')} />
          </div>
          {destination && (
            <BuzzCard
              lat={destination.lat}
              lng={destination.lng}
              label={destination.label?.slice(0, 200) ?? ''}
            />
          )}
        </>
      )}
    </div>
  );
}

function warningText(code: string, t: ReturnType<typeof useI18n>['t']): string {
  const failed = /^engine_failed_(.+)$/.exec(code);
  if (failed) return t('risk.warning.engine_failed', { engine: failed[1]! });
  const key = `risk.warning.${code}`;
  return isKey(key) ? t(key) : code;
}

function Head({ color, label }: { color: string; label: string }) {
  return (
    <th className="py-1.5 font-semibold" scope="col">
      <span
        aria-hidden="true"
        className="mr-1.5 inline-block h-1 w-4 align-middle"
        style={{ background: color }}
      />
      {label}
    </th>
  );
}

function Row({
  label,
  options,
  show,
}: {
  label: string;
  options: RouteOption[];
  show: (option: RouteOption) => string;
}) {
  return (
    <tr className="border-b border-line">
      <th className="py-1 text-left font-sans font-normal text-soft" scope="row">
        {label}
      </th>
      {options.map((option, index) => (
        <td key={index} className={cx('py-1', index === 0 && 'font-semibold')}>
          {show(option)}
        </td>
      ))}
    </tr>
  );
}
