/* The driver's situation right now: movement, last signal, next stop and open warnings. */
import { Focus, Navigation } from 'lucide-react';
import { useI18n } from '../i18n';
import { formatClock } from '../lib/format';
import { motionOf, motionText, useNow } from '../lib/motion';
import type { Alert, Courier, Order, OrdersResponse } from '../lib/types';
import { Button, cx } from '../ui/base';
import { Section } from '../ui/overlay';
import { alertText } from './alertText';
import { GpsBadges } from './GpsBadges';
import type { SequenceStop } from './sequence';

export function CourierLive({
  courier,
  data,
  nextStop,
  alerts,
  following,
  onFollow,
  focused,
  onFocus,
  onOrder,
}: {
  courier: Courier;
  data: OrdersResponse;
  nextStop: SequenceStop | undefined;
  alerts: Alert[];
  following: boolean;
  onFollow: () => void;
  focused: boolean;
  onFocus: () => void;
  onOrder: (id: string) => void;
}) {
  const { t } = useI18n();
  const now = useNow();
  const motion = motionOf(courier, now);
  const order: Order | undefined = data.orders.find((o) => o.id === nextStop?.orderId);
  // GPS warnings already show as badges.
  const warnings = alerts.filter((a) => a.courierId === courier.id && a.type !== 'gps_fraud');
  const active = courier.state === 'active';
  return (
    <Section title={t('live.now')}>
      <div className="flex items-end justify-between gap-3">
        <p>
          <span
            className={cx(
              'tabular-nums block text-3xl leading-none font-bold',
              (motion.kind === 'stale' || motion.kind === 'paused') && '!text-lg text-warn-ink',
              motion.kind === 'none' && '!text-lg text-soft',
              motion.kind === 'stopped' && '!text-xl',
            )}
            data-testid="driver-speed"
          >
            {active ? motionText(motion, t) : t(`access.state.${courier.state}`)}
          </span>
          {courier.position && (
            <span className="text-xs text-soft">
              {t('follow.updated', { time: formatClock(courier.position.at) })}
            </span>
          )}
        </p>
        {active &&
          courier.position &&
          courier.sharing &&
          (following ? (
            <span className="text-xs font-semibold text-route">{t('follow.active')}</span>
          ) : (
            <Button variant="primary" onClick={onFollow}>
              <Navigation size={16} />
              {t('follow.start')}
            </Button>
          ))}
      </div>
      {active && (
        <div className="mt-2">
          {focused ? (
            <p className="text-xs font-semibold text-route">{t('solo.active')}</p>
          ) : (
            <Button className="max-md:!min-h-11" onClick={onFocus}>
              <Focus size={16} />
              {t('solo.start')}
            </Button>
          )}
        </div>
      )}
      <dl className="mt-3 grid grid-cols-[88px_1fr] gap-x-3 gap-y-1">
        <dt className="text-soft">{t('live.nextStop')}</dt>
        <dd className="min-w-0">
          {nextStop && order ? (
            <button
              type="button"
              className="block max-w-full truncate text-left underline underline-offset-4"
              onClick={() => onOrder(order.id)}
            >
              {nextStop.label}
            </button>
          ) : (
            <span className="text-soft">{t('courier.noOrders')}</span>
          )}
        </dd>
        {order?.etaAt != null && (
          <>
            <dt className="text-soft">{t('queue.eta')}</dt>
            <dd className="num">{formatClock(order.etaAt)}</dd>
          </>
        )}
      </dl>
      <div className="mt-2">
        <GpsBadges flags={courier.gpsFlags} />
      </div>
      {warnings.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1">
          {warnings.map((alert) => (
            <li
              key={alert.id}
              className="rounded-[6px] border border-warn/60 px-2 py-1 text-[13px]"
            >
              {alertText(alert, data, t)}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
