import { Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import { formatDateTime, formatDistance } from '../lib/format';
import type { Order } from '../lib/types';
import { buttonClass, Input, Segmented, Select } from '../ui/base';
import { PerformanceReport } from './PerformanceReport';
import { Drawer, Section, LoadFailed } from '../ui/overlay';

type Item = Order & { receivedBy: string; distanceM: number | null; durationMin: number };
const PERIODS = ['today', 'yesterday', '7d', 'all'] as const;

export function HistoryPanel({
  tick,
  onOrder,
  onClose,
}: {
  tick: number;
  onOrder: (id: string) => void;
  onClose: () => void;
}) {
  const { t, locale, errorText } = useI18n();
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>('today');
  const [q, setQ] = useState('');
  const [view, setView] = useState<'deliveries' | 'performance'>('deliveries');
  const [items, setItems] = useState<Item[] | null>(null);
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [courierId, setCourierId] = useState('');
  const [status, setStatus] = useState<'delivered' | 'failed'>('delivered');
  const [drivers, setDrivers] = useState<{ id: string; name: string }[]>([]);
  const query = new URLSearchParams({
    period,
    q,
    status,
    ...(courierId && { courierId }),
  }).toString();

  useEffect(() => {
    let alive = true;
    api<{ couriers: { id: string; name: string }[] }>('/api/couriers').then(
      (res) => alive && setDrivers(res.couriers),
      (error) => alive && setFailure(errorText(error)),
    );
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    api<{ items: Item[] }>(`/api/orders/history?${query}`).then(
      (res) => {
        if (!alive) return;
        setItems(res.items);
        setFailure('');
      },
      (error) => alive && setFailure(errorText(error)),
    );
    return () => {
      alive = false;
    };
  }, [query, tick, attempt]);

  return (
    <Drawer title={t('history.title')} onClose={onClose}>
      <Segmented
        label={t('report.view')}
        className="mx-4 mt-3 shrink-0"
        value={view}
        onChange={setView}
        options={[
          { id: 'deliveries', label: t('report.deliveries') },
          { id: 'performance', label: t('report.performance') },
        ]}
      />
      {view === 'performance' ? (
        <PerformanceReport tick={tick} />
      ) : (
        <>
          <Section title={t('menu.history')}>
            <Segmented
              label={t('menu.history')}
              value={period}
              onChange={setPeriod}
              options={PERIODS.map((id) => ({ id, label: t(`history.${id}`) }))}
            />
            <Segmented
              label={t('history.status')}
              className="mt-2"
              value={status}
              onChange={setStatus}
              options={[
                { id: 'delivered', label: t('history.delivered') },
                { id: 'failed', label: t('history.failed') },
              ]}
            />
            <div className="mt-2">
              <Select
                label={t('history.driver')}
                value={courierId}
                onChange={setCourierId}
                options={[
                  { id: '', label: t('history.allDrivers') },
                  ...drivers.map((driver) => ({ id: driver.id, label: driver.name })),
                ]}
              />
            </div>
            <div className="mt-2 flex gap-2">
              <Input
                aria-label={t('common.search')}
                placeholder={t('common.search')}
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              <a
                className={buttonClass()}
                href={`/api/orders/history.csv?${query}`}
                download
                aria-label={t('history.csv')}
                title={t('history.csv')}
              >
                <Download size={16} />
                CSV
              </a>
            </div>
          </Section>
          {failure && <LoadFailed message={failure} onRetry={() => setAttempt((v) => v + 1)} />}
          <ul className="stagger divide-y divide-line">
            {items?.length === 0 && <li className="p-4 text-soft">{t('history.empty')}</li>}
            {items?.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="block w-full px-4 py-2.5 text-left hover:bg-wash"
                  onClick={() => onOrder(item.id)}
                >
                  <span className="flex justify-between gap-2">
                    <span className="font-semibold">
                      <span className="num mr-2 text-xs">{item.label}</span>
                      {item.customer}
                    </span>
                    <span className="num text-xs text-soft">
                      {item.deliveredAt && formatDateTime(item.deliveredAt, locale)}
                    </span>
                  </span>
                  <span className="num block text-xs text-soft">
                    {item.courier?.name ?? '—'} · {item.durationMin} min
                    {item.distanceM !== null && ` · ${formatDistance(item.distanceM, locale)}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Drawer>
  );
}
