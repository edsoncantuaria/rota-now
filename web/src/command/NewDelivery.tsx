import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { nearest } from '../lib/geo';
import { parseClock } from '../lib/format';
import type { LatLng, Order, StoreRef } from '../lib/types';
import { PlaceField } from '../planner/PlaceField';
import { Button, CopyButton, Field, Input, Select } from '../ui/base';
import { Modal } from '../ui/overlay';

interface Region extends LatLng {
  id: string;
}

export function NewDelivery({
  stores,
  onClose,
  onCreated,
}: {
  stores: StoreRef[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const { t, errorText } = useI18n();
  const [form, setForm] = useState({
    customer: '',
    customerPhone: '',
    storeId: stores[0]?.id ?? '',
    note: '',
    deadline: '',
  });
  const [address, setAddress] = useState('');
  const [point, setPoint] = useState<LatLng | null>(null);
  const [regions, setRegions] = useState<Region[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ order: Order; deliveryCode: string } | null>(null);

  useEffect(() => {
    api<{ regions: Region[] }>('/api/city').then(
      (city) => setRegions(city.regions),
      () => undefined,
    );
  }, []);

  const submit = async () => {
    const next: Record<string, string> = {};
    if (form.customer.trim().length < 3) next.customer = t('auth.field.invalid');
    if (!/^(55)?[1-9]{2}9?\d{8}$/.test(form.customerPhone.replace(/\D/g, '')))
      next.customerPhone = t('new.invalidPhone');
    if (!point || address.trim().length < 6) next.address = t('new.needPin');
    const dueAt = form.deadline.trim() ? parseClock(form.deadline, Date.now()) : null;
    if (form.deadline.trim() && dueAt === null) next.deadline = t('new.invalidTime');
    setErrors(next);
    setProblem('');
    if (Object.keys(next).length > 0 || !point) return;
    setBusy(true);
    try {
      const res = await api<{ order: Order; deliveryCode: string }>('/api/orders', {
        body: {
          customer: form.customer,
          customerPhone: form.customerPhone,
          address: address.slice(0, 120),
          region: nearest(point, regions)?.id ?? 'centro',
          storeId: form.storeId,
          note: form.note,
          destLat: point.lat,
          destLng: point.lng,
          ...(dueAt ? { dueAt } : {}),
        },
      });
      setCreated(res);
      onCreated();
    } catch (error) {
      if (error instanceof ApiError)
        setErrors(Object.fromEntries(error.details.map((d) => [d.field, t('auth.field.invalid')])));
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  if (created)
    return (
      <Modal
        title={t('new.createdTitle', { label: created.order.label })}
        onClose={onClose}
        footer={
          <Button variant="primary" onClick={onClose}>
            {t('common.close')}
          </Button>
        }
      >
        <p className="mb-3 text-soft">{t('new.codeText')}</p>
        <p className="num mb-4 text-4xl font-bold tracking-[0.3em]" data-testid="delivery-code">
          {created.deliveryCode}
        </p>
        {created.order.trackPath && (
          <CopyButton
            value={`${location.origin}${created.order.trackPath}`}
            label={t('new.copyLink')}
          />
        )}
      </Modal>
    );

  const bind = (key: 'customer' | 'customerPhone' | 'note' | 'deadline') => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value })),
  });

  return (
    <Modal
      title={t('new.title')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" type="submit" form="new-delivery" disabled={busy}>
            {t('new.create')}
          </Button>
        </>
      }
    >
      <form
        id="new-delivery"
        noValidate
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label={t('order.customer')} error={errors.customer}>
          {(f) => <Input {...f} {...bind('customer')} data-autofocus autoComplete="off" />}
        </Field>
        <Field label={t('common.phone')} error={errors.customerPhone}>
          {(f) => (
            <Input
              {...f}
              {...bind('customerPhone')}
              inputMode="tel"
              placeholder="(21) 98888-7777"
            />
          )}
        </Field>
        <div className="flex flex-col gap-1 sm:col-span-2">
          <span className="text-xs font-semibold text-soft">{t('new.store')}</span>
          <Select
            label={t('new.store')}
            value={form.storeId}
            onChange={(storeId) => setForm((f) => ({ ...f, storeId }))}
            options={stores.map((s) => ({ id: s.id, label: s.name }))}
          />
        </div>
        <div className="sm:col-span-2">
          <PlaceField
            label={t('common.address')}
            text={address}
            located={!!point}
            error={errors.address}
            onText={(text) => {
              setAddress(text);
              setPoint(null);
            }}
            onPick={(picked, label) => {
              setPoint(picked);
              setAddress(label.slice(0, 120));
              setErrors((e) => ({ ...e, address: '' }));
            }}
          />
          <p className="mt-1 text-xs text-soft" aria-live="polite">
            {point ? (
              <span className="num text-route">
                {t('new.pinned')} · {point.lat.toFixed(5)}, {point.lng.toFixed(5)}
              </span>
            ) : (
              t('new.addressHint')
            )}
          </p>
        </div>
        <Field label={t('new.deadline')} error={errors.deadline}>
          {(f) => (
            <Input {...f} {...bind('deadline')} className="num" placeholder="HH:MM" maxLength={5} />
          )}
        </Field>
        <Field label={t('common.note')}>
          {(f) => <Input {...f} {...bind('note')} maxLength={140} />}
        </Field>
        {problem && (
          <p role="alert" className="text-danger sm:col-span-2">
            {problem}
          </p>
        )}
      </form>
    </Modal>
  );
}
