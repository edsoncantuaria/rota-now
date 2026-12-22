import { isKey, type Key } from '../i18n';
import type { Alert, OrdersResponse } from '../lib/types';
import { reasonText } from '../risk/bands';

type T = (key: Key, values?: Record<string, string | number>) => string;

const known = (key: string, t: T): string => (isKey(key) ? t(key) : key);

/** Order an alert refers to; detour alerts carry it in their data. */
export const alertOrderId = (alert: Alert): string | null =>
  alert.orderId ?? (typeof alert.data.orderId === 'string' ? alert.data.orderId : null);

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
  if (alert.type === 'detour')
    return t('alerts.detour', {
      name: String(alert.data.courierName ?? name),
      category: known(`risk.category.${String(alert.data.category)}`, t),
      reason: reasonText(String(alert.data.reason), t),
    });
  if (alert.type === 'gps_fraud')
    return t('alerts.gps_fraud', {
      name: String(alert.data.courierName ?? name),
      signal: known(`gps.${String(alert.data.signal)}`, t),
    });
  return t(
    alert.data.kind === 'arrived_pickup' ? 'alerts.geofence_pickup' : 'alerts.geofence_dropoff',
    { label },
  );
}
