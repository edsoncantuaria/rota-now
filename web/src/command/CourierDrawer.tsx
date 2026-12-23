import { excessOf } from '../../../src/domain/capacity';
import { measures, OverCapacity } from '../ui/Capacity';
import { CapacityEditor } from './CapacityEditor';
import { History, Tags } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import { formatDateTime, initials } from '../lib/format';
import type { Alert, Courier, Order, OrdersResponse, Proposal, Replay } from '../lib/types';
import { Button, buttonClass, CopyButton, cx } from '../ui/base';
import { Drawer, Section, StatusTag, useFeedback } from '../ui/overlay';
import { maskPhone, telHref } from '../lib/phone';
import { Chat } from './Chat';
import { CourierLive } from './CourierLive';
import { RouteChanges } from './RouteChanges';
import type { SequenceStop } from './sequence';

interface Pairing {
  code: string;
  payload: string;
  expiresAt: number;
}

export function CourierDrawer({
  courier,
  orders,
  color,
  tick,
  readOnly,
  onClose,
  onChanged,
  onOrder,
  onReplay,
  onLabels,
  data,
  nextStop,
  alerts,
  following,
  onFollow,
  focused,
  onFocus,
  proposals,
}: {
  data: OrdersResponse;
  nextStop: SequenceStop | undefined;
  alerts: Alert[];
  following: boolean;
  onFollow: () => void;
  focused: boolean;
  onFocus: () => void;
  proposals: Proposal[];
  courier: Courier;
  orders: Order[];
  color: string;
  tick: number;
  readOnly: boolean;
  onClose: () => void;
  onChanged: () => void;
  onOrder: (id: string) => void;
  onReplay: (replay: Replay) => void;
  onLabels: () => void;
}) {
  const { t, locale, errorText } = useI18n();
  const { toast, confirm } = useFeedback();
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => setPairing(null), [courier.id]);

  useEffect(() => {
    if (pairing && canvas.current)
      void QRCode.toCanvas(canvas.current, pairing.payload, {
        width: 176,
        margin: 2,
        color: { dark: '#11161c', light: '#ffffff' },
      });
  }, [pairing]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      onChanged();
    } catch (error) {
      toast(errorText(error), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const mine = orders.filter(
    (o) =>
      o.courier?.id === courier.id && !['delivered', 'failed', 'canceled'].includes(o.storedStatus),
  );

  return (
    <Drawer title={courier.name} eyebrow={t(`vehicle.${courier.vehicle}`)} onClose={onClose}>
      <CourierLive
        courier={courier}
        data={data}
        nextStop={nextStop}
        alerts={alerts}
        following={following}
        onFollow={onFollow}
        focused={focused}
        onFocus={onFocus}
        onOrder={onOrder}
      />
      <RouteChanges proposals={proposals} readOnly={readOnly} onChanged={onChanged} />
      <Section title={t('order.courier')}>
        <div className="flex items-center gap-3">
          {courier.photoUrl ? (
            <img
              src={courier.photoUrl}
              alt={t('courier.photoAlt', { name: courier.name })}
              className="size-16 rounded-full border-2 object-cover"
              style={{ borderColor: color }}
            />
          ) : (
            <span
              className="num grid size-16 place-items-center rounded-full border-2 text-lg font-bold"
              style={{ borderColor: color }}
            >
              {initials(courier.name)}
            </span>
          )}
          <dl className="grid flex-1 grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
            <dt className="text-soft">{t('common.phone')}</dt>
            <dd className="num">
              <a className="underline" href={telHref(courier.phone)}>
                {maskPhone(courier.phone)}
              </a>
            </dd>
            <dt className="text-soft">{t('courier.battery')}</dt>
            <dd className="num">{courier.battery === null ? '—' : `${courier.battery}%`}</dd>
            <dt className="text-soft">{t('capacity.title')}</dt>
            <dd className="num">
              {courier.capacityKg === null && courier.capacityM3 === null
                ? t('capacity.none')
                : measures(courier.capacityKg, courier.capacityM3, locale)}
            </dd>
            {(courier.cargo.weightKg > 0 || courier.cargo.volumeM3 > 0) && (
              <>
                <dt className="text-soft">{t('capacity.onBoard')}</dt>
                <dd className="num">
                  {measures(courier.cargo.weightKg, courier.cargo.volumeM3, locale)}
                </dd>
              </>
            )}
          </dl>
        </div>
        <OverCapacity excess={excessOf(courier.cargo, courier)} className="mt-2" />
        {!readOnly && <CapacityEditor courier={courier} onChanged={onChanged} />}
        {!readOnly && (
          <div className="mt-3 flex flex-wrap gap-2">
            <label
              className={cx(buttonClass(), 'focus-within:outline-2 focus-within:outline-select')}
            >
              {courier.photoUrl ? t('courier.photoChange') : t('courier.photoAdd')}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file)
                    void run(() =>
                      api(`/api/couriers/${courier.id}/photo`, { method: 'PUT', raw: file }),
                    );
                }}
              />
            </label>
            {courier.photoUrl && (
              <Button
                onClick={() =>
                  run(() => api(`/api/couriers/${courier.id}/photo`, { method: 'DELETE' }))
                }
              >
                {t('courier.photoRemove')}
              </Button>
            )}
          </div>
        )}
      </Section>

      {!readOnly && courier.state !== 'suspended' && (
        <Section title={t('courier.pairing')}>
          {pairing ? (
            <div className="flex flex-wrap items-center gap-4" data-testid="pairing">
              <canvas
                ref={canvas}
                role="img"
                aria-label={t('courier.qrLabel')}
                className="rounded-[3px] border border-line"
              />
              <div className="min-w-0 flex-1">
                <p className="eyebrow">{t('courier.code')}</p>
                <p className="num text-2xl font-bold tracking-[0.12em]" data-testid="pairing-code">
                  {pairing.code}
                </p>
                <p className="mb-2 text-xs text-soft">
                  {t('courier.expires', { time: formatDateTime(pairing.expiresAt, locale) })}
                </p>
                <p className="mb-2 text-xs text-soft">{t('courier.scan')}</p>
                <div className="flex flex-wrap gap-2">
                  <CopyButton value={pairing.code} label={t('common.copy')} />
                  <Button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await api(`/api/couriers/${courier.id}/pairing`, { method: 'DELETE' });
                        setPairing(null);
                        toast(t('courier.revoked'));
                      })
                    }
                  >
                    {t('courier.revoke')}
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <Button
              variant={courier.state === 'invited' ? 'primary' : 'outline'}
              disabled={busy}
              onClick={() =>
                run(async () =>
                  setPairing(
                    await api<Pairing>(`/api/couriers/${courier.id}/pairing`, { method: 'POST' }),
                  ),
                )
              }
            >
              {t('courier.generate')}
            </Button>
          )}
        </Section>
      )}

      <Section title={t('courier.orders')}>
        {mine.length === 0 && <p className="text-soft">{t('courier.noOrders')}</p>}
        <ul className="stagger divide-y divide-line">
          {mine.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                className="flex min-h-11 w-full items-center justify-between gap-2 text-left hover:bg-wash"
                onClick={() => onOrder(o.id)}
              >
                <span className="truncate">
                  <span className="num mr-2 text-xs">{o.label}</span>
                  {o.customer}
                </span>
                <StatusTag status={o.status} />
              </button>
            </li>
          ))}
        </ul>
        <Button
          className="mt-2 w-full"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              onReplay(await api<Replay>(`/api/couriers/${courier.id}/replay`));
            } catch (error) {
              const missing = (error as { status?: number }).status === 404;
              toast(missing ? t('courier.noReplay') : errorText(error), 'bad');
            } finally {
              setBusy(false);
            }
          }}
        >
          <History size={16} />
          {t('courier.replay')}
        </Button>
        {mine.length > 0 && (
          <Button className="mt-2" onClick={onLabels}>
            <Tags size={16} />
            {t('label.manifest')}
          </Button>
        )}
      </Section>

      <Section title={t('chat.recent')}>
        <Chat base={`/api/couriers/${courier.id}`} tick={tick} readOnly={readOnly} />
      </Section>

      {!readOnly && (
        <Section title={t('courier.remove')}>
          <Button
            className="!text-danger"
            disabled={busy}
            onClick={async () => {
              const yes = await confirm({
                title: t('courier.removeTitle', { name: courier.name }),
                text: t('courier.removeText'),
                confirm: t('courier.remove'),
              });
              if (!yes) return;
              await run(() => api(`/api/couriers/${courier.id}`, { method: 'DELETE' }));
              onClose();
            }}
          >
            {t('courier.remove')}
          </Button>
        </Section>
      )}
    </Drawer>
  );
}
