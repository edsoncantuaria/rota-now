import { BatteryMedium, PanelLeftClose, Plus } from 'lucide-react';
import { useI18n } from '../i18n';
import { formatClock } from '../lib/format';
import { motionOf, motionText, useNow } from '../lib/motion';
import type { Courier, Order, Proposal, Vehicle } from '../lib/types';
import { Button, cx, IconButton, Segmented } from '../ui/base';
import { StatusTag } from '../ui/overlay';
import { VehicleIcon } from '../ui/VehicleIcon';
import { FLEET } from '../lib/vehicles';
import { useRef, useState } from 'react';
import { useExit } from '../ui/useExit';
import { FilterChips } from './FilterChips';
import type { Filter } from './filters';
import { GpsBadges } from './GpsBadges';
import type { CourierRoute } from './useOperation';

export function Queue({
  tab,
  onTab,
  orders,
  couriers,
  routes,
  allOrders,
  focused,
  proposals,
  selected,
  readOnly,
  unread,
  onOrder,
  onCourier,
  onAddCourier,
  onHide,
  filter,
  counts,
  onFilter,
}: {
  tab: 'orders' | 'couriers';
  onTab: (tab: 'orders' | 'couriers') => void;
  orders: Order[];
  couriers: Courier[];
  routes: CourierRoute[];
  allOrders: Order[];
  /** Focused driver: the loads are theirs only. */
  focused: string | null;
  proposals: Proposal[];
  selected: string | null;
  readOnly: boolean;
  unread: Set<string>;
  onOrder: (id: string) => void;
  onCourier: (id: string) => void;
  onAddCourier: () => void;
  onHide: () => void;
  filter: Filter;
  counts: Record<Filter, number>;
  onFilter: (filter: Filter) => void;
}) {
  const { t } = useI18n();
  const now = useNow();
  const root = useRef<HTMLElement>(null);
  useExit(root, 'panel');
  const [fleet, setFleet] = useState<Vehicle | 'all'>('all');
  const waiting = proposals.filter((p) => p.status === 'pending');
  const awaitingTag = (
    <span className="anim-pop rounded-[2px] border border-select px-1.5 text-[11px] leading-5 font-semibold text-select">
      {t('change.awaiting')}
    </span>
  );
  const shownCouriers = couriers.filter((c) => fleet === 'all' || c.vehicle === fleet);
  return (
    <section
      ref={root}
      aria-label={t('queue.title')}
      data-testid="queue"
      className="sheet ticks anim-rise absolute inset-x-0 bottom-0 z-10 flex max-h-[58dvh] flex-col md:top-[128px] md:right-auto md:bottom-8 md:left-4 md:max-h-none md:w-[332px] lg:top-[76px]"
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
          <PanelLeftClose size={18} />
        </IconButton>
      </div>
      {tab === 'orders' && <FilterChips filter={filter} counts={counts} onFilter={onFilter} />}
      {focused && (
        <p className="border-b border-line bg-wash px-3 py-1.5 text-xs" data-testid="queue-focus">
          {t('solo.queue')}
        </p>
      )}
      <ul className="stagger min-h-0 flex-1 divide-y divide-line overflow-y-auto">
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
                    {waiting.some((p) => p.orderId === order.id) && awaitingTag}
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
        {tab === 'couriers' && couriers.length > 0 && (
          <li className="flex gap-1 p-1.5">
            {(['all', ...FLEET] as const).map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={fleet === id}
                aria-label={t(id === 'all' ? 'fleet.all' : `vehicle.${id}`)}
                title={t(id === 'all' ? 'fleet.all' : `vehicle.${id}`)}
                onClick={() => setFleet(id)}
                className={cx(
                  'lift grid min-h-10 flex-1 place-items-center rounded-[6px] border text-xs font-semibold md:min-h-8',
                  fleet === id ? 'border-route text-route' : 'border-line text-soft',
                )}
              >
                {id === 'all' ? t('fleet.all') : <VehicleIcon vehicle={id} />}
              </button>
            ))}
          </li>
        )}
        {tab === 'couriers' && couriers.length === 0 && (
          <li className="p-4 text-soft">{t('queue.emptyCouriers')}</li>
        )}
        {tab === 'couriers' &&
          shownCouriers.map((courier) => {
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
                  data-off-map={focused !== null && focused !== courier.id}
                  onClick={() => onCourier(courier.id)}
                  className={cx(
                    'flex w-full items-center gap-3 border-l-2 border-transparent px-3 py-2.5 text-left hover:bg-wash',
                    selected === courier.id && '!border-select bg-wash',
                    focused === courier.id && '!border-route',
                    focused !== null && focused !== courier.id && 'opacity-55',
                  )}
                >
                  <span
                    className="grid size-9 shrink-0 place-items-center rounded-full border-[3px]"
                    style={{ borderColor: color }}
                    title={t(`vehicle.${courier.vehicle}`)}
                  >
                    <VehicleIcon vehicle={courier.vehicle} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{courier.name}</span>
                    <span className="block truncate text-xs text-soft">
                      {courier.state !== 'active' ? (
                        t(`access.state.${courier.state}`)
                      ) : (
                        <>
                          <span
                            className="font-bold text-ink tabular-nums"
                            data-testid="queue-speed"
                          >
                            {motionText(motionOf(courier, now), t)}
                          </span>
                          {courier.sharing && ` · ${t('queue.load', { n: load })}`}
                        </>
                      )}
                    </span>
                    {waiting.some((p) => p.courierId === courier.id) && awaitingTag}
                    <GpsBadges flags={courier.gpsFlags} />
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
            <Plus size={16} />
            {t('queue.addCourier')}
          </Button>
        </div>
      )}
    </section>
  );
}
