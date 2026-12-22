import { useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import type { Vehicle } from '../lib/types';
import { Button, Field, Input, Segmented } from '../ui/base';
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
  const [errors, setErrors] = useState<{ name?: string; phone?: string; form?: string }>({});
  const submit = async () => {
    const next = {
      ...(name.trim().length < 3 ? { name: t('auth.field.invalid') } : {}),
      ...(!/^(55)?[1-9]{2}9?\d{8}$/.test(phone.replace(/\D/g, ''))
        ? { phone: t('new.invalidPhone') }
        : {}),
    };
    setErrors(next);
    if (Object.keys(next).length) return;
    try {
      const res = await api<{ id: string }>('/api/couriers', { body: { name, phone, vehicle } });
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
              onChange={(e) => setPhone(e.target.value)}
            />
          )}
        </Field>
        <Segmented
          label={t('courier.vehicle')}
          value={vehicle}
          onChange={setVehicle}
          options={[
            { id: 'moto', label: t('vehicle.moto') },
            { id: 'bike', label: t('vehicle.bike') },
          ]}
        />
        {errors.form && (
          <p role="alert" className="text-danger">
            {errors.form}
          </p>
        )}
      </form>
    </Modal>
  );
}
