import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isKey, useI18n, type Key } from '../i18n';
import { api } from '../lib/api';
import { formatClock, formatDistance } from '../lib/format';
import type { LatLng, Vehicle } from '../lib/types';
import { Button, cx } from '../ui/base';
import { useFeedback } from '../ui/overlay';
import { AuditRecord } from './AuditRecord';
import { FAST_COLOR, SAFE_COLOR } from './bands';
import { BuzzCard } from './BuzzCard';
import { CameraNotice, RouteAlert, SourceStatus } from './RouteNotices';
import { RouteStatus } from './RouteStatus';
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
/**
 * Warnings that change the decision. Coverage and cameras have their own blocks, and how the
 * route was computed belongs to RouteStatus.
 */
const NOTICES = new Set([
  'zones_over_engine_limit',
  'safe_route_crosses_critical',
  'safe_route_crosses_high',
  'no_safer_alternative',
  'stop_access_through_risk',
  'demo_data',
]);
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
                  {t('risk.safePoint')}: {t('risk.safePointOnMap')}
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
          {notices(result).length > 0 && (
            <ul className="rounded-[3px] border border-warn p-2 text-xs text-warn-ink">
              {notices(result).map((key) => (
                <li key={key}>{t(key)}</li>
              ))}
            </ul>
          )}
          <CameraNotice result={result} />
          <SourceStatus result={result} />
          <p className="text-xs font-semibold" data-testid="route-heuristic">
            {t('risk.heuristic')}
          </p>
          <RouteStatus result={result} />
          <AuditRecord key={`${result.audit_key}:${approved}`} auditKey={result.audit_key} />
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

const notices = (result: RiskRoute): Key[] =>
  result.warnings
    .filter((code) => NOTICES.has(code))
    .map((code) => `risk.warning.${code}`)
    .filter(isKey);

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
