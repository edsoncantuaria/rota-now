import { BatteryMedium, PanelLeftClose, Plus } from 'lucide-react';
import { useI18n } from '../i18n';
import { formatClock, initials } from '../lib/format';
import type { Courier, Order } from '../lib/types';
import { Button, cx, IconButton, Segmented } from '../ui/base';
import { StatusTag } from '../ui/overlay';
import type { CourierRoute } from './useOperation';

export function Queue({
  tab,
  onTab,
  orders,
  couriers,
  routes,
  allOrders,
  selected,
  readOnly,
  unread,
  onOrder,
  onCourier,
  onAddCourier,
  onHide,
}: {
  tab: 'orders' | 'couriers';
  onTab: (tab: 'orders' | 'couriers') => void;
  orders: Order[];
  couriers: Courier[];
  routes: CourierRoute[];
  allOrders: Order[];
  selected: string | null;
  readOnly: boolean;
  unread: Set<string>;
  onOrder: (id: string) => void;
  onCourier: (id: string) => void;
  onAddCourier: () => void;
  onHide: () => void;
}) {
  const { t } = useI18n();
  return (
    <section
      aria-label={t('queue.title')}
      data-testid="queue"
      className="sheet ticks anim-rise absolute inset-x-0 bottom-0 z-10 flex max-h-[58dvh] flex-col md:top-[76px] md:right-auto md:bottom-8 md:left-4 md:max-h-none md:w-[332px]"
    >
      <div className="flex items-center gap-1 border-b border-line p-1.5">
        <Segmented
          label={t('queue.title')}
          className="flex-1"
          value={tab}
          onChange={onTab}
          options={[
            {
              id: 'orders',
              label: (
                <>
                  {t('queue.orders')} <span className="num text-soft">{orders.length}</span>
                </>
              ),
            },
            {
              id: 'couriers',
              label: (
                <>
                  {t('queue.couriers')} <span className="num text-soft">{couriers.length}</span>
                </>
              ),
            },
          ]}
        />
        <IconButton label={t('queue.hide')} onClick={onHide}>
          <PanelLeftClose size={17} />
        </IconButton>
      </div>
      <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
        {tab === 'orders' && orders.length === 0 && (
          <li className="p-4 text-soft">{t('queue.emptyOrders')}</li>
        )}
        {tab === 'orders' &&
          orders.map((order) => (
            <li key={order.id}>
              <button
                type="button"
                data-testid="queue-order"
                aria-current={selected === order.id}
                onClick={() => onOrder(order.id)}
                className={cx(
                  'block w-full border-l-2 border-transparent px-3 py-2.5 text-left hover:bg-wash',
                  selected === order.id && '!border-select bg-wash',
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="num text-xs font-bold">{order.label}</span>
                  <span className="flex items-center gap-1.5">
                    {unread.has(order.id) && (
                      <span className="size-2 rounded-full bg-select" title={t('order.chat')} />
                    )}
                    <StatusTag status={order.status} />
                  </span>
                </span>
                <span className="block truncate font-semibold">{order.customer}</span>
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-xs text-soft">{order.address}</span>
                  <span
                    className={cx(
                      'num shrink-0 text-xs',
                      order.lateMin > 0 ? 'font-bold text-danger' : 'text-soft',
                    )}
                  >
                    {order.lateMin > 0
                      ? t('queue.lateBy', { min: order.lateMin })
                      : formatClock(order.dueAt)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        {tab === 'couriers' && couriers.length === 0 && (
          <li className="p-4 text-soft">{t('queue.emptyCouriers')}</li>
        )}
        {tab === 'couriers' &&
          couriers.map((courier) => {
            const color = routes.find((r) => r.courierId === courier.id)?.color;
            const load = allOrders.filter(
              (o) =>
                o.courier?.id === courier.id &&
                !['delivered', 'failed', 'canceled'].includes(o.storedStatus),
            ).length;
            return (
              <li key={courier.id}>
                <button
                  type="button"
                  data-testid="queue-courier"
                  aria-current={selected === courier.id}
                  onClick={() => onCourier(courier.id)}
                  className={cx(
                    'flex w-full items-center gap-3 border-l-2 border-transparent px-3 py-2.5 text-left hover:bg-wash',
                    selected === courier.id && '!border-select bg-wash',
                  )}
                >
                  <span
                    className="num grid size-9 shrink-0 place-items-center rounded-full border-[3px] text-xs font-bold"
                    style={{ borderColor: color }}
                  >
                    {initials(courier.name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{courier.name}</span>
                    <span className="block truncate text-xs text-soft">
                      {courier.state === 'invited'
                        ? t('queue.invited')
                        : !courier.sharing
                          ? t('queue.paused')
                          : courier.position
                            ? `${t('queue.load', { n: load })} · ${formatClock(courier.position.at)}`
                            : t('queue.noSignal')}
                    </span>
                  </span>
                  {courier.battery !== null && (
                    <span className="num flex items-center gap-1 text-xs text-soft">
                      <BatteryMedium size={14} aria-hidden="true" />
                      {courier.battery}%
                    </span>
                  )}
                </button>
              </li>
            );
          })}
      </ul>
      {tab === 'couriers' && !readOnly && (
        <div className="border-t border-line p-2">
          <Button className="w-full" onClick={onAddCourier}>
            <Plus size={15} />
            {t('queue.addCourier')}
          </Button>
        </div>
      )}
    </section>
  );
}
