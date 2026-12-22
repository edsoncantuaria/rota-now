import type { Key } from '../i18n';
import type { Alert, OrdersResponse } from '../lib/types';

type T = (key: Key, values?: Record<string, string | number>) => string;

/** Localized sentence for an alert, built from its structured data. */
export function alertText(alert: Alert, data: OrdersResponse, t: T): string {
  const label = data.orders.find((o) => o.id === alert.orderId)?.label ?? '';
  const name = data.couriers.find((c) => c.id === alert.courierId)?.name ?? t('order.courier');
  const num = (key: string) => Number(alert.data[key] ?? 0);
  if (alert.type === 'sla_risk') return t('alerts.sla_risk', { label, min: num('riskMin') });
  if (alert.type === 'late') {
    const order = data.orders.find((o) => o.id === alert.orderId);
    return t('alerts.late', { label, min: order?.lateMin || num('lateMin') });
  }
  if (alert.type === 'courier_stopped')
    return t('alerts.courier_stopped', { name, min: num('stoppedMinutes') });
  if (alert.type === 'infeasible_window') return t('alerts.infeasible_window');
  return t(
    alert.data.kind === 'arrived_pickup' ? 'alerts.geofence_pickup' : 'alerts.geofence_dropoff',
    { label },
  );
}
