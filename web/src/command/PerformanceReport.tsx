import { Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import { formatDistance } from '../lib/format';
import { buttonClass, Segmented } from '../ui/base';
import { LoadFailed } from '../ui/overlay';
import { VehicleIcon } from '../ui/VehicleIcon';
import type { Courier } from '../lib/types';

interface DriverRow {
  courierId: string;
  name: string;
  vehicle: Courier['vehicle'];
  delivered: number;
  failed: number;
  onTimePct: number | null;
  avgMinutes: number | null;
  utilizationPct: number | null;
  distanceM: number;
}
interface Performance {
  totals: { delivered: number; failed: number; onTimePct: number | null; distanceM: number };
  drivers: DriverRow[];
}

const PERIODS = ['today', '7d', '30d'] as const;
const percent = (value: number | null) => (value === null ? '—' : `${value}%`);

/** Punctuality and utilization per driver, with the same numbers in the CSV. */
export function PerformanceReport({ tick }: { tick: number }) {
  const { t, locale, errorText } = useI18n();
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>('7d');
  const [report, setReport] = useState<Performance | null>(null);

  useEffect(() => {
    let alive = true;
    api<Performance>(`/api/reports/performance?period=${period}`).then(
      (res) => {
        if (!alive) return;
        setReport(res);
        setFailure('');
      },
      (error) => alive && setFailure(errorText(error)),
    );
    return () => {
      alive = false;
    };
  }, [period, tick, attempt]);

  return (
    <div data-testid="performance">
      {failure && <LoadFailed message={failure} onRetry={() => setAttempt((v) => v + 1)} />}
      <div className="flex flex-col gap-2 border-b border-line p-4">
        <Segmented
          label={t('report.period')}
          value={period}
          onChange={setPeriod}
          options={PERIODS.map((id) => ({ id, label: t(`report.${id}`) }))}
        />
        {report && (
          <dl className="grid grid-cols-4 gap-2">
            {(
              [
                ['report.delivered', report.totals.delivered],
                ['report.failed', report.totals.failed],
                ['report.onTime', percent(report.totals.onTimePct)],
                ['report.distance', formatDistance(report.totals.distanceM, locale)],
              ] as const
            ).map(([key, value]) => (
              <div key={key} data-testid={key}>
                <dt className="text-xs text-soft">{t(key)}</dt>
                <dd className="num text-base font-bold">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        <a
          className={buttonClass('outline', 'self-start')}
          href={`/api/reports/performance.csv?period=${period}`}
          download
        >
          <Download size={16} />
          {t('history.csv')}
        </a>
      </div>
      <ul className="stagger divide-y divide-line">
        {report?.drivers.length === 0 && <li className="p-4 text-soft">{t('report.empty')}</li>}
        {report?.drivers.map((driver) => (
          <li key={driver.courierId} className="px-4 py-2.5">
            <p className="flex items-center gap-2 font-semibold">
              <VehicleIcon vehicle={driver.vehicle} size={16} />
              {driver.name}
            </p>
            <p className="text-xs text-soft">
              {t('report.line', {
                delivered: driver.delivered,
                failed: driver.failed,
                onTime: percent(driver.onTimePct),
              })}
            </p>
            <p className="text-xs text-soft">
              {t('report.usage', {
                usage: percent(driver.utilizationPct),
                average: driver.avgMinutes === null ? '—' : `${driver.avgMinutes} min`,
                distance: formatDistance(driver.distanceM, locale),
              })}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
