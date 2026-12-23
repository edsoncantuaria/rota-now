import { ExternalLink, Phone, Tag } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isKey, useI18n } from '../i18n';
import { api } from '../lib/api';
import { formatClock, formatDateTime, formatDistance, formatMoney } from '../lib/format';
import { maskPhone, telHref } from '../lib/phone';
import type {
  Courier,
  Occurrence,
  OrderDetail,
  OrdersResponse,
  Payment,
  Proposal,
  Status,
} from '../lib/types';
import { Button, buttonClass, CopyButton, cx } from '../ui/base';
import { Drawer, Section, StatusTag, useFeedback, LoadFailed } from '../ui/overlay';
import { Chat } from './Chat';
import { RouteChanges, useChangeNotice, useReplaceGuard, type ChangeReply } from './RouteChanges';
import { excessOf, type Excess } from '../../../src/domain/capacity';
import { measures, OverCapacity } from '../ui/Capacity';
import { DeliveryException } from './DeliveryException';
import { RouteCompare } from '../risk/RouteCompare';
import type { RiskRoute } from '../risk/types';

/** Next step a dispatcher may record by hand; delivery itself needs the courier's proof. */
const ADVANCE: Partial<Record<Status, Status>> = {
  assigned: 'en_route_pickup',
  en_route_pickup: 'picked_up',
  picked_up: 'en_route_dropoff',
  en_route_dropoff: 'arrived',
};

interface Candidate {
  courierId: string;
  distanceM: number;
  activeCount: number;
  paused: boolean;
  courier: Courier;
  excess: Excess | null;
}

export function OrderDrawer({
  id,
  tick,
  readOnly,
  payments,
  startAssign,
  compare,
  onLabel,
  onClose,
  onChanged,
  onCourier,
  proposals,
}: {
  id: string;
  tick: number;
  readOnly: boolean;
  payments: OrdersResponse['payments'];
  startAssign: boolean;
  compare: { result: RiskRoute | null; onResult: (result: RiskRoute | null) => void };
  onLabel: () => void;
  onClose: () => void;
  onChanged: () => void;
  onCourier: (id: string) => void;
  /** Route changes about this load. */
  proposals: Proposal[];
}) {
  const { t, locale, errorText } = useI18n();
  const { toast, confirm } = useFeedback();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [assigning, setAssigning] = useState(startAssign);
  const [busy, setBusy] = useState(false);
  const notice = useChangeNotice();
  const replace = useReplaceGuard();
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);
  // While a change waits for the driver, withdrawing it is the only way to change course.
  const waiting = proposals.some((p) => p.status === 'pending');

  useEffect(() => {
    let alive = true;
    Promise.all([
      api<{ order: OrderDetail }>(`/api/orders/${id}`),
      api<{ occurrences: Occurrence[] }>(`/api/orders/${id}/occurrences`),
    ]).then(
      ([detail, list]) => {
        if (!alive) return;
        setOrder(detail.order);
        setOccurrences(list.occurrences);
        setFailure('');
      },
      (error) => alive && setFailure(errorText(error)),
    );
    return () => {
      alive = false;
    };
  }, [id, tick, attempt]);

  useEffect(() => setAssigning(startAssign), [id, startAssign]);

  useEffect(() => {
    if (!assigning) return;
    api<{ candidates: Candidate[] }>(`/api/orders/${id}/candidates`).then(
      (res) => setCandidates(res.candidates),
      (error) => toast(errorText(error), 'bad'),
    );
  }, [assigning, id, tick]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast(errorText(error), 'bad');
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  if (!order || order.id !== id)
    return failure ? (
      <Drawer title={t('order.unavailable')} onClose={onClose}>
        <LoadFailed message={failure} onRetry={() => setAttempt((v) => v + 1)} />
      </Drawer>
    ) : (
      <Drawer title={t('common.loading')} onClose={onClose}>
        <Section title={t('common.loading')}>
          <div className="h-24 rounded-[3px] bg-wash" />
        </Section>
      </Drawer>
    );

  const open = !['delivered', 'failed', 'canceled'].includes(order.storedStatus);
  const next = ADVANCE[order.storedStatus];
  const trackUrl = order.trackPath ? `${location.origin}${order.trackPath}` : null;
  const due = Math.max(0, payments.feeCents - order.paidCents);

  return (
    <Drawer
      title={order.customer}
      eyebrow={<span className="num">{order.label}</span>}
      onClose={onClose}
      actions={<StatusTag status={order.status} />}
    >
      <Section title={t('order.customer')}>
        <dl className="grid grid-cols-[88px_1fr] gap-x-3 gap-y-1.5">
          <dt className="text-soft">{t('order.pickup')}</dt>
          <dd>{order.store.name}</dd>
          <dt className="text-soft">{t('order.dropoff')}</dt>
          <dd>
            {order.address}
            {!order.street && (order.houseNumber || order.complement) && (
              <span className="block">
                {[order.houseNumber, order.complement].filter(Boolean).join(', ')}
              </span>
            )}
            {order.reference && (
              <span className="block text-xs text-soft">
                {t('address.reference')}: {order.reference}
              </span>
            )}
          </dd>
          <dt className="text-soft">{t('order.due')}</dt>
          <dd className={cx('num', order.lateMin > 0 && 'font-bold text-danger')}>
            {formatClock(order.dueAt)}
            {order.lateMin > 0 && ` · ${t('queue.lateBy', { min: order.lateMin })}`}
          </dd>
          <dt className="text-soft">{t('common.phone')}</dt>
          <dd>
            <a
              className="num inline-flex items-center gap-1.5 underline"
              href={telHref(order.customerPhone)}
            >
              <Phone size={14} />
              {maskPhone(order.customerPhone)}
            </a>
          </dd>
          {(order.weightKg !== null || order.volumeM3 !== null) && (
            <>
              <dt className="text-soft">{t('capacity.cargo')}</dt>
              <dd className="num">{measures(order.weightKg, order.volumeM3, locale)}</dd>
            </>
          )}
          {order.note && (
            <>
              <dt className="text-soft">{t('common.note')}</dt>
              <dd>{order.note}</dd>
            </>
          )}
          {order.failureReason && (
            <>
              <dt className="text-soft">{t('status.failed')}</dt>
              <dd className="text-danger">
                {isKey(`occurrence.${order.failureCode}`) && (
                  <b className="block">
                    {t(`occurrence.${order.failureCode}` as 'occurrence.other')}
                  </b>
                )}
                {order.failureReason}
              </dd>
            </>
          )}
        </dl>
      </Section>

      <Section title={t('order.courier')}>
        {order.courier ? (
          <Button className="w-full justify-between" onClick={() => onCourier(order.courier!.id)}>
            <span>{order.courier.name}</span>
            <span className="num text-soft">
              {order.etaMin !== null && `${t('queue.eta')} ${order.etaMin} min`}
            </span>
          </Button>
        ) : (
          <p className="text-soft">{t('status.pending')}</p>
        )}
        {open && order.courier && (
          <OverCapacity excess={excessOf(order.courier.cargo, order.courier)} className="mt-2" />
        )}
        {!readOnly && open && (
          <div className="mt-2 flex flex-wrap gap-2">
            {!waiting && (
              <Button
                variant={order.courier ? 'outline' : 'primary'}
                aria-expanded={assigning}
                onClick={() => setAssigning((v) => !v)}
              >
                {order.courier ? t('order.reassign') : t('order.assign')}
              </Button>
            )}
            {next && order.courier && (
              <Button
                disabled={busy}
                onClick={() =>
                  run(() =>
                    api(`/api/orders/${id}/transition`, {
                      body: { to: next, expectedVersion: order.version },
                    }),
                  )
                }
              >
                {t('order.advance', { status: t(`status.${next}`) })}
              </Button>
            )}
          </div>
        )}
        {assigning && !waiting && !readOnly && open && (
          <div className="mt-3">
            <p className="eyebrow mb-1">{t('order.chooseCourier')}</p>
            {candidates?.length === 0 && <p className="text-soft">{t('order.noCandidates')}</p>}
            <ul className="divide-y divide-line border-y border-line">
              {candidates?.map((c) => (
                <li key={c.courierId}>
                  <button
                    type="button"
                    disabled={busy || c.paused || c.courierId === order.courier?.id}
                    className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-2 px-1 py-1 text-left hover:bg-wash disabled:opacity-50"
                    onClick={() =>
                      run(async () => {
                        if (!(await replace.allow([c.courierId, order.courier?.id]))) return;
                        const reply = await api<ChangeReply>(`/api/orders/${id}/assign`, {
                          body: {
                            courierId: c.courierId,
                            expectedCourierId: order.courier?.id ?? null,
                          },
                        });
                        notice(reply);
                        setAssigning(false);
                      })
                    }
                  >
                    <span className="font-semibold">{c.courier.name}</span>
                    <span className="num text-xs text-soft">
                      {c.paused
                        ? t('queue.paused')
                        : `${c.distanceM < 1e9 ? formatDistance(c.distanceM, locale) : t('queue.noSignal')} · ${t('queue.load', { n: c.activeCount })}`}
                    </span>
                    {/* Its own line: the figures must not squeeze the name and distance. */}
                    <OverCapacity excess={c.excess} className="w-full" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Section>

      <RouteChanges proposals={proposals} readOnly={readOnly} onChanged={onChanged} />

      {open && (
        <Section title={t('risk.compareTitle')}>
          <RouteCompare
            stops={[
              { lat: order.store.lat, lng: order.store.lng, label: order.store.name },
              { ...order.dest, label: order.address },
            ]}
            vehicle={order.courier?.vehicle ?? 'moto'}
            readOnly={readOnly}
            result={compare.result}
            onResult={compare.onResult}
          />
        </Section>
      )}

      <Section title={t('label.title')}>
        <Button onClick={onLabel} data-testid="open-label">
          <Tag size={16} />
          {t('label.open')}
        </Button>
      </Section>

      {trackUrl && (
        <Section title={t('order.tracking')}>
          <p className="num mb-2 truncate text-xs text-soft" data-testid="track-url">
            {trackUrl}
          </p>
          <div className="flex gap-2">
            <CopyButton value={trackUrl} label={t('common.copy')} />
            <a className={buttonClass()} href={order.trackPath!} target="_blank" rel="noreferrer">
              <ExternalLink size={16} />
              {t('common.open')}
            </a>
          </div>
        </Section>
      )}

      <Section title={t('order.pod')}>
        {order.pod ? (
          <div data-testid="pod">
            <div className="grid grid-cols-2 gap-2">
              <figure>
                <img
                  src={order.pod.photoUrl}
                  alt={t('order.podPhoto')}
                  className="h-28 w-full rounded-[3px] border border-line object-cover"
                />
                <figcaption className="eyebrow mt-1">{t('order.podPhoto')}</figcaption>
              </figure>
              <figure>
                <img
                  src={order.pod.signatureUrl}
                  alt={t('order.podSignature')}
                  className="h-28 w-full rounded-[3px] border border-line bg-white object-contain p-1"
                />
                <figcaption className="eyebrow mt-1">{t('order.podSignature')}</figcaption>
              </figure>
            </div>
            <dl className="mt-2 grid grid-cols-[110px_1fr] gap-x-3 gap-y-1">
              <dt className="text-soft">{t('order.receivedBy')}</dt>
              <dd className="font-semibold">{order.pod.receivedBy}</dd>
              <dt className="text-soft">PIN</dt>
              <dd className="font-semibold text-route">{t('order.pinOk')}</dd>
              <dt className="text-soft">{t('order.podAt')}</dt>
              <dd className="num">{formatDateTime(order.pod.capturedAt, locale)}</dd>
              {order.pod.lat !== null && order.pod.lng !== null && (
                <>
                  <dt className="text-soft">GPS</dt>
                  <dd className="num text-xs">
                    {order.pod.lat.toFixed(5)}, {order.pod.lng.toFixed(5)}
                  </dd>
                </>
              )}
            </dl>
          </div>
        ) : (
          <p className="text-soft">
            {order.storedStatus === 'delivered' && order.receivedBy
              ? `${t('order.receivedBy')}: ${order.receivedBy}`
              : t('order.podPending')}
          </p>
        )}
      </Section>

      {order.courier && (
        <Section title={t('order.chat')}>
          <Chat base={`/api/orders/${id}`} tick={tick} readOnly={readOnly} />
        </Section>
      )}

      {occurrences.length > 0 && (
        <Section title={t('order.occurrences')}>
          <ul className="flex flex-col gap-2">
            {occurrences.map((o) => (
              <li key={o.id} className="rounded-[3px] border border-warn/60 p-2">
                <span className="font-semibold">
                  {isKey(`occurrence.${o.reason}`)
                    ? t(`occurrence.${o.reason}` as 'occurrence.other')
                    : o.reason}
                </span>
                {o.note && <span className="block text-soft">{o.note}</span>}
                {o.photoUrl && (
                  <img src={o.photoUrl} alt="" className="mt-1 h-24 rounded-[2px] object-cover" />
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {payments.enabled && (
        <Section title={t('order.payment')}>
          <p className="num mb-2">
            {formatMoney(payments.feeCents, payments.currency, locale)} · {t('order.paid')}{' '}
            {formatMoney(order.paidCents, payments.currency, locale)} · {t('order.due_amount')}{' '}
            {formatMoney(due, payments.currency, locale)}
          </p>
          <ul className="mb-2 flex flex-col gap-1.5">
            {order.payments.map((p) => (
              <PaymentRow key={p.id} payment={p} />
            ))}
          </ul>
          {!readOnly && due > 0 && order.storedStatus !== 'canceled' && (
            <div className="flex gap-2">
              {(['pix', 'card'] as const).map((method) => (
                <Button
                  key={method}
                  disabled={busy}
                  onClick={() =>
                    run(() =>
                      api(`/api/payments/orders/${id}`, { body: { method, installments: 1 } }),
                    )
                  }
                >
                  {t(method === 'pix' ? 'order.chargePix' : 'order.chargeCard')}
                </Button>
              ))}
            </div>
          )}
        </Section>
      )}

      <Section title={t('order.timeline')}>
        <ol className="border-l border-line pl-4">
          {order.events
            .filter((e) => isKey(`event.${e.type}`))
            .map((e, index) => (
              <li key={`${e.type}-${e.at}-${index}`} className="relative py-1">
                <span
                  aria-hidden="true"
                  className="absolute top-2.5 -left-[20.5px] size-2 rounded-full border border-route bg-sheet"
                />
                <span className="num mr-2 text-xs text-soft">{formatClock(e.at)}</span>
                {t(`event.${e.type}` as 'event.created')}
                {e.type === 'pickup_offsite' && (
                  <span className="num ml-1 text-xs text-warn-ink">
                    (
                    {e.detail === 'location_unavailable'
                      ? t('event.locationUnavailable')
                      : e.detail}
                    )
                  </span>
                )}
              </li>
            ))}
        </ol>
      </Section>

      {!readOnly && !waiting && <DeliveryException order={order} onChanged={onChanged} />}

      {!readOnly && open && !waiting && (
        <Section title={t('order.cancel')}>
          <Button
            className="!text-danger"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const driver = order.courier?.onRoute ? order.courier.name : null;
                const pending = await replace.waiting([order.courier?.id]);
                const text = driver
                  ? t('change.cancelOnRouteText', { name: driver })
                  : t('order.cancelText');
                const yes = await confirm({
                  title: t('order.cancelTitle', { label: order.label }),
                  text: pending
                    ? `${text} ${t('change.replaceText', { name: pending.courierName })}`
                    : text,
                  confirm: driver ? t('change.propose') : t('order.cancel'),
                  cancel: t('order.keep'),
                });
                if (yes)
                  notice(await api<ChangeReply>(`/api/orders/${id}/cancel`, { method: 'POST' }));
              })
            }
          >
            {t('order.cancel')}
          </Button>
        </Section>
      )}
    </Drawer>
  );
}

function PaymentRow({ payment }: { payment: Payment }) {
  const { t, locale } = useI18n();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-line px-2 py-1.5">
      <span className="num">
        {formatMoney(payment.amountCents, payment.currency, locale)} ·{' '}
        {isKey(`order.payment.${payment.status}`)
          ? t(`order.payment.${payment.status}` as 'order.payment.pending')
          : payment.status}
      </span>
      {payment.pixCode && payment.status === 'pending' && (
        <CopyButton value={payment.pixCode} label={t('order.copyPix')} />
      )}
      {payment.checkoutUrl && payment.status === 'pending' && (
        <a className={buttonClass()} href={payment.checkoutUrl} target="_blank" rel="noreferrer">
          {t('order.checkout')}
        </a>
      )}
    </li>
  );
}
