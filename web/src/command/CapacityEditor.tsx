import { useState } from 'react';
import { MAX_VOLUME_M3, MAX_WEIGHT_KG } from '../../../src/domain/capacity';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import type { Courier } from '../lib/types';
import { Button } from '../ui/base';
import { MeasureField, readMeasure } from '../ui/Capacity';
import { Modal } from '../ui/overlay';

/** The vehicle limits of one driver; an empty field means no limit. */
export function CapacityEditor({
  courier,
  onChanged,
}: {
  courier: Courier;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button className="mt-2" onClick={() => setOpen(true)}>
        {t('capacity.edit')}
      </Button>
      {open && (
        <CapacityForm
          courier={courier}
          onClose={(saved) => {
            setOpen(false);
            if (saved) onChanged();
          }}
        />
      )}
    </>
  );
}

function CapacityForm({
  courier,
  onClose,
}: {
  courier: Courier;
  onClose: (saved: boolean) => void;
}) {
  const { t, errorText } = useI18n();
  const [weight, setWeight] = useState(String(courier.capacityKg ?? ''));
  const [volume, setVolume] = useState(String(courier.capacityM3 ?? ''));
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const capacityKg = readMeasure(weight, MAX_WEIGHT_KG);
  const capacityM3 = readMeasure(volume, MAX_VOLUME_M3);
  const save = async () => {
    if (capacityKg === undefined || capacityM3 === undefined) return;
    setBusy(true);
    try {
      await api(`/api/couriers/${courier.id}`, {
        method: 'PATCH',
        body: { capacityKg, capacityM3 },
      });
      onClose(true);
    } catch (error) {
      setProblem(errorText(error));
      setBusy(false);
    }
  };
  return (
    <Modal
      title={t('capacity.editTitle', { name: courier.name })}
      onClose={() => onClose(false)}
      footer={
        <>
          <Button onClick={() => onClose(false)}>{t('common.cancel')}</Button>
          <Button variant="primary" type="submit" form="capacity" disabled={busy}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form
        id="capacity"
        noValidate
        className="grid grid-cols-2 gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <MeasureField
          label={t('capacity.maxWeight')}
          value={weight}
          error={capacityKg === undefined ? t('capacity.invalid') : undefined}
          onChange={setWeight}
        />
        <MeasureField
          label={t('capacity.maxVolume')}
          value={volume}
          error={capacityM3 === undefined ? t('capacity.invalid') : undefined}
          onChange={setVolume}
        />
        <p className="col-span-2 text-xs text-soft">{t('capacity.hint')}</p>
        {problem && (
          <p role="alert" className="col-span-2 text-danger">
            {problem}
          </p>
        )}
      </form>
    </Modal>
  );
}
