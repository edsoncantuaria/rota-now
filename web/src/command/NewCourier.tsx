import { useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import type { Vehicle } from '../lib/types';
import { isPhone, maskPhone } from '../lib/phone';
import { FLEET } from '../lib/vehicles';
import { Button, cx, Field, Input } from '../ui/base';
import { MeasureField, readMeasure } from '../ui/Capacity';
import { MAX_VOLUME_M3, MAX_WEIGHT_KG } from '../../../src/domain/capacity';
import { VehicleIcon } from '../ui/VehicleIcon';
import { Modal } from '../ui/overlay';

export function NewCourier({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { t, errorText } = useI18n();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [vehicle, setVehicle] = useState<Vehicle>('moto');
  const [weight, setWeight] = useState('');
  const [volume, setVolume] = useState('');
  const [errors, setErrors] = useState<
    Partial<Record<'name' | 'phone' | 'weight' | 'volume' | 'form', string>>
  >({});
  const submit = async () => {
    const capacityKg = readMeasure(weight, MAX_WEIGHT_KG);
    const capacityM3 = readMeasure(volume, MAX_VOLUME_M3);
    const next = {
      ...(capacityKg === undefined ? { weight: t('capacity.invalid') } : {}),
      ...(capacityM3 === undefined ? { volume: t('capacity.invalid') } : {}),
      ...(name.trim().length < 3 ? { name: t('auth.field.invalid') } : {}),
      ...(!isPhone(phone) ? { phone: t('new.invalidPhone') } : {}),
    };
    setErrors(next);
    if (Object.keys(next).length) return;
    try {
      const res = await api<{ id: string }>('/api/couriers', {
        body: {
          name,
          phone,
          vehicle,
          ...(capacityKg ? { capacityKg } : {}),
          ...(capacityM3 ? { capacityM3 } : {}),
        },
      });
      onCreated(res.id);
    } catch (error) {
      setErrors({ form: errorText(error) });
    }
  };
  return (
    <Modal
      title={t('courier.newTitle')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" type="submit" form="new-courier">
            {t('queue.addCourier')}
          </Button>
        </>
      }
    >
      <form
        id="new-courier"
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label={t('common.name')} error={errors.name}>
          {(f) => (
            <Input {...f} data-autofocus value={name} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <Field label={t('common.phone')} error={errors.phone}>
          {(f) => (
            <Input
              {...f}
              inputMode="tel"
              placeholder="(21) 98888-7777"
              value={phone}
              onChange={(e) => setPhone(maskPhone(e.target.value))}
            />
          )}
        </Field>
        <fieldset>
          <legend className="mb-1 text-xs font-semibold text-soft">{t('courier.vehicle')}</legend>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {FLEET.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={vehicle === id}
                onClick={() => setVehicle(id)}
                className={cx(
                  'lift flex min-h-16 flex-col items-center justify-center gap-1 rounded-[6px] border px-1 text-xs font-semibold',
                  vehicle === id ? 'border-route text-route' : 'border-line text-soft',
                )}
              >
                <VehicleIcon vehicle={id} size={22} />
                {t(`vehicle.${id}`)}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <MeasureField
            label={t('capacity.maxWeight')}
            value={weight}
            error={errors.weight}
            onChange={setWeight}
          />
          <MeasureField
            label={t('capacity.maxVolume')}
            value={volume}
            error={errors.volume}
            onChange={setVolume}
          />
        </div>
        {errors.form && (
          <p role="alert" className="text-danger">
            {errors.form}
          </p>
        )}
      </form>
    </Modal>
  );
}
