import { useEffect, useState } from 'react';
import { composeAddress, filledParts } from '../../../src/domain/address-fields';
import { emptyAddress, isPinned, type AddressValue } from '../address/model';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { nearest } from '../lib/geo';
import { parseClock } from '../lib/format';
import type { LatLng, Order, StoreRef } from '../lib/types';
import { Button, CopyButton, Field, Input, Segmented, Select } from '../ui/base';
import { Modal } from '../ui/overlay';
import { isPhone, maskPhone } from '../lib/phone';
import { PointPicker } from './PointPicker';
import { MeasureField, readMeasure } from '../ui/Capacity';
import { MAX_VOLUME_M3, MAX_WEIGHT_KG } from '../../../src/domain/capacity';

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
    weight: '',
    volume: '',
  });
  const [dropoff, setDropoff] = useState<AddressValue>(emptyAddress);
  const [origin, setOrigin] = useState<'saved' | 'adhoc'>(stores.length > 0 ? 'saved' : 'adhoc');
  const [pickupName, setPickupName] = useState('');
  const [pickup, setPickup] = useState<AddressValue>(emptyAddress);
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
    if (!isPhone(form.customerPhone)) next.customerPhone = t('new.invalidPhone');
    const point = isPinned(dropoff) ? { lat: dropoff.lat!, lng: dropoff.lng! } : null;
    if (!point) next.address = t('new.needPin');
    if (!dropoff.street.trim()) next.street = t('address.needStreet');
    if (!dropoff.city.trim()) next.city = t('address.needCity');
    if (origin === 'adhoc') {
      if (!isPinned(pickup)) next.pickup = t('new.needPin');
      if (!pickup.street.trim()) next.pickupStreet = t('address.needStreet');
      if (!pickup.city.trim()) next.pickupCity = t('address.needCity');
    }
    const dueAt = form.deadline.trim() ? parseClock(form.deadline, Date.now()) : null;
    if (form.deadline.trim() && dueAt === null) next.deadline = t('new.invalidTime');
    const weightKg = readMeasure(form.weight, MAX_WEIGHT_KG);
    const volumeM3 = readMeasure(form.volume, MAX_VOLUME_M3);
    if (weightKg === undefined) next.weight = t('capacity.invalid');
    if (volumeM3 === undefined) next.volume = t('capacity.invalid');
    setErrors(next);
    setProblem('');
    if (Object.keys(next).length > 0 || !point) return;
    setBusy(true);
    try {
      const res = await api<{ order: Order; deliveryCode: string }>('/api/orders', {
        body: {
          customer: form.customer,
          customerPhone: form.customerPhone,
          ...filledParts(dropoff),
          address: composeAddress(dropoff),
          region: nearest(point, regions)?.id ?? 'centro',
          ...(origin === 'saved'
            ? { storeId: form.storeId }
            : {
                pickup: {
                  ...(pickupName.trim() ? { name: pickupName.trim() } : {}),
                  ...filledParts(pickup),
                  address: composeAddress(pickup),
                  lat: pickup.lat,
                  lng: pickup.lng,
                },
              }),
          note: form.note,
          destLat: point.lat,
          destLng: point.lng,
          ...(dueAt ? { dueAt } : {}),
          ...(weightKg ? { weightKg } : {}),
          ...(volumeM3 ? { volumeM3 } : {}),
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
              onChange={(e) => setForm((f) => ({ ...f, customerPhone: maskPhone(e.target.value) }))}
              inputMode="tel"
              placeholder="(21) 98888-7777"
            />
          )}
        </Field>
        <div className="flex flex-col gap-2 sm:col-span-2">
          <span className="text-xs font-semibold text-soft">{t('new.store')}</span>
          <Segmented
            label={t('new.store')}
            value={origin}
            onChange={setOrigin}
            options={[
              { id: 'saved', label: t('new.savedPlace') },
              { id: 'adhoc', label: t('new.otherAddress') },
            ]}
          />
          {origin === 'saved' ? (
            <Select
              label={t('new.savedPlace')}
              value={form.storeId}
              onChange={(storeId) => setForm((f) => ({ ...f, storeId }))}
              options={stores.map((s) => ({ id: s.id, label: s.name }))}
            />
          ) : (
            <>
              <Field label={t('new.pickupName')}>
                {(f) => (
                  <Input
                    {...f}
                    value={pickupName}
                    maxLength={80}
                    onChange={(e) => setPickupName(e.target.value)}
                  />
                )}
              </Field>
              <PointPicker
                label={t('new.pickupAddress')}
                value={pickup}
                error={errors.pickup}
                missing={{ street: !!errors.pickupStreet, city: !!errors.pickupCity }}
                onChange={setPickup}
              />
            </>
          )}
        </div>
        <div className="sm:col-span-2">
          <PointPicker
            label={t('new.dropoffAddress')}
            value={dropoff}
            error={errors.address}
            missing={{ street: !!errors.street, city: !!errors.city }}
            onChange={setDropoff}
          />
        </div>
        <Field label={t('new.deadline')} error={errors.deadline}>
          {(f) => (
            <Input {...f} {...bind('deadline')} className="num" placeholder="HH:MM" maxLength={5} />
          )}
        </Field>
        <Field label={t('common.note')}>
          {(f) => <Input {...f} {...bind('note')} maxLength={140} />}
        </Field>
        <MeasureField
          label={t('capacity.weight')}
          value={form.weight}
          error={errors.weight}
          onChange={(weight) => setForm((f) => ({ ...f, weight }))}
        />
        <MeasureField
          label={t('capacity.volume')}
          value={form.volume}
          error={errors.volume}
          onChange={(volume) => setForm((f) => ({ ...f, volume }))}
        />
        {problem && (
          <p role="alert" className="text-danger sm:col-span-2">
            {problem}
          </p>
        )}
      </form>
    </Modal>
  );
}
