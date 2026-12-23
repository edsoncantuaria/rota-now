import { useRef, useState } from 'react';
import { useExit } from '../ui/useExit';
import { excessOf, totalCargo } from '../../../src/domain/capacity';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import { formatClock } from '../lib/format';
import type { Alert, LatLng, OrdersResponse, Proposal } from '../lib/types';
import { Button, cx, Select } from '../ui/base';
import { useFeedback } from '../ui/overlay';
import { alertOrderId, alertText } from './alertText';
import { useChangeNotice, useReplaceGuard, type ChangeReply } from './RouteChanges';

export function AlertsPanel({
  alerts,
  data,
  proposals,
  readOnly,
  onOrder,
  onPlanner,
  onShow,
  onChanged,
}: {
  alerts: Alert[];
  data: OrdersResponse;
  proposals: Proposal[];
  readOnly: boolean;
  onOrder: (id: string) => void;
  onPlanner: () => void;
  onShow: (point: LatLng, name: string) => void;
  onChanged: () => void;
}) {
  const { t, errorText } = useI18n();
  const { toast } = useFeedback();
  const notice = useChangeNotice();
  const replace = useReplaceGuard();
  const root = useRef<HTMLElement>(null);
  useExit(root, 'drawer-right');
  const [reassigning, setReassigning] = useState<string | null>(null);
  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (error) {
      toast(errorText(error), 'bad');
    }
    onChanged();
  };
  const awaiting = (orderId: string | null) =>
    !!orderId && proposals.some((p) => p.status === 'pending' && p.orderId === orderId);
  const order = { open: 0, acknowledged: 1, resolved: 2 };
  const severity = (a: Alert) => (a.severity === 'critical' ? 0 : a.severity === 'warning' ? 1 : 2);
  const sorted = [...alerts].sort(
    (a, b) => order[a.status] - order[b.status] || severity(a) - severity(b),
  );
  return (
    <section
      ref={root}
      aria-label={t('alerts.title')}
      data-testid="alerts"
      className="sheet ticks anim-rise absolute top-[120px] right-2 left-2 z-30 max-h-[70dvh] overflow-auto !bg-sheet lg:top-[76px] md:right-4 md:left-auto md:w-[408px]"
    >
      <h2 className="eyebrow border-b border-line px-4 py-3">{t('alerts.title')}</h2>
      {sorted.length === 0 && <p className="p-4 text-soft">{t('alerts.empty')}</p>}
      <ul className="stagger divide-y divide-line">
        {sorted.map((alert) => (
          <li
            key={alert.id}
            data-testid={`alert-${alert.type}`}
            className={cx(
              'border-l-[3px] px-4 py-3',
              alert.severity === 'critical'
                ? 'border-danger'
                : alert.severity === 'warning'
                  ? 'border-warn'
                  : 'border-line',
            )}
          >
            <p className="font-semibold">{alertText(alert, data, t)}</p>
            <p className="num text-xs text-soft">
              {formatClock(alert.createdAt)}
              {alert.status === 'acknowledged' && ` · ${t('alerts.acked')}`}
            </p>
            {alert.type === 'detour' && !!alert.data.note && (
              <p className="mt-1 text-[13px]">“{String(alert.data.note)}”</p>
            )}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {alertOrderId(alert) && (
                <Button onClick={() => onOrder(alertOrderId(alert)!)}>
                  {t('alerts.openOrder')}
                </Button>
              )}
              {(alert.type === 'detour' || alert.type === 'gps_fraud') && (
                <Button
                  onClick={() =>
                    onShow(
                      { lat: Number(alert.data.lat), lng: Number(alert.data.lng) },
                      alertText(alert, data, t),
                    )
                  }
                >
                  {t('alerts.showOnMap')}
                </Button>
              )}
              {!readOnly && !!alert.data.eventId && !alert.data.confirmed && (
                <Button
                  onClick={() =>
                    run(() =>
                      api(`/api/risk/events/${String(alert.data.eventId)}/confirm`, {
                        method: 'POST',
                      }),
                    )
                  }
                >
                  {t('risk.confirmEvent')}
                </Button>
              )}
              {alert.type === 'infeasible_window' && (
                <Button onClick={onPlanner}>{t('alerts.openPlanner')}</Button>
              )}
              {/* Reassigning now would replace the proposal without saying so. */}
              {awaiting(alert.orderId) && (
                <span className="self-center text-xs font-semibold text-select">
                  {t('change.awaiting')}
                </span>
              )}
              {!readOnly &&
                alert.orderId &&
                alert.severity !== 'info' &&
                !awaiting(alert.orderId) && (
                  <Button
                    aria-expanded={reassigning === alert.id}
                    onClick={() => setReassigning((v) => (v === alert.id ? null : alert.id))}
                  >
                    {t('alerts.reassign')}
                  </Button>
                )}
              {!readOnly && alert.status === 'open' && (
                <Button
                  variant="quiet"
                  onClick={() =>
                    run(() => api(`/api/alerts/${alert.id}/acknowledge`, { method: 'POST' }))
                  }
                >
                  {t('alerts.ack')}
                </Button>
              )}
            </div>
            {reassigning === alert.id && (
              <div className="mt-2">
                <Select
                  label={t('alerts.reassign')}
                  value=""
                  placeholder={t('planner.chooseCourier')}
                  options={data.couriers
                    .filter((c) => c.state === 'active' && c.id !== alert.courierId)
                    .map((c) => {
                      const load = data.orders.find((o) => o.id === alert.orderId);
                      const over = load && excessOf(totalCargo([c.cargo, load]), c);
                      return {
                        id: c.id,
                        label: over ? `${c.name} · ${t('capacity.exceeds')}` : c.name,
                      };
                    })}
                  onChange={(courierId) => {
                    setReassigning(null);
                    void run(async () => {
                      const holder = data.orders.find((o) => o.id === alert.orderId)?.courier?.id;
                      if (!(await replace.allow([courierId, holder]))) return;
                      notice(
                        await api<ChangeReply>(`/api/alerts/${alert.id}/reassign`, {
                          body: { courierId },
                        }),
                      );
                    });
                  }}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
