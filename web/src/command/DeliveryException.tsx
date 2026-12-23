import { CalendarClock, PackageX } from 'lucide-react';
import { useId, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import { dueFrom } from '../lib/due';
import type { OrderDetail } from '../lib/types';
import { Button, Field, Input, Segmented, Select } from '../ui/base';
import { Modal, Section, useFeedback } from '../ui/overlay';
import { useChangeNotice, useReplaceGuard, type ChangeReply } from './RouteChanges';

const REASONS = ['absent', 'address', 'no_code', 'refused', 'damaged', 'delayed', 'other'] as const;
type Reason = (typeof REASONS)[number];

/** The dispatcher closes a delivery as failed, or puts a failed one back in the queue. */
export function DeliveryException({
  order,
  onChanged,
}: {
  order: OrderDetail;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const failed = order.storedStatus === 'failed';
  const failable =
    !!order.courier && !['pending', 'delivered', 'canceled'].includes(order.storedStatus);
  if (!failed && !failable) return null;
  const close = (changed: boolean) => {
    setOpen(false);
    if (changed) onChanged();
  };
  return (
    <Section title={t('exception.title')}>
      {failed ? (
        <Button variant="primary" onClick={() => setOpen(true)}>
          <CalendarClock size={15} />
          {t('exception.reschedule')}
        </Button>
      ) : (
        <Button onClick={() => setOpen(true)}>
          <PackageX size={15} />
          {t('exception.fail')}
        </Button>
      )}
      {open && failed && <RescheduleForm order={order} onClose={close} />}
      {open && !failed && <FailForm order={order} onClose={close} />}
    </Section>
  );
}

interface FormProps {
  order: OrderDetail;
  onClose: (changed: boolean) => void;
}

/** Sends the change once; any refusal is shown and the board reloads. */
function useSend(onClose: FormProps['onClose']) {
  const { errorText } = useI18n();
  const { toast } = useFeedback();
  const notice = useChangeNotice();
  const replace = useReplaceGuard();
  const [busy, setBusy] = useState(false);
  const send = async (path: string, body: unknown, done: string, courierId?: string) => {
    setBusy(true);
    try {
      if (courierId && !(await replace.allow([courierId]))) return setBusy(false);
      if (!notice(await api<ChangeReply>(path, { body }))) toast(done);
      onClose(true);
    } catch (error) {
      toast(errorText(error), 'bad');
      setBusy(false);
    }
  };
  return { busy, send };
}

function FailForm({ order, onClose }: FormProps) {
  const { t } = useI18n();
  const { busy, send } = useSend(onClose);
  const [code, setCode] = useState<Reason>('absent');
  const [note, setNote] = useState('');
  const id = useId();
  return (
    <Modal
      role="alertdialog"
      title={t('exception.failTitle', { label: order.label })}
      onClose={() => onClose(false)}
      footer={
        <>
          <Button onClick={() => onClose(false)}>{t('common.cancel')}</Button>
          <Button variant="danger" type="submit" form={id} disabled={busy}>
            {t('exception.fail')}
          </Button>
        </>
      }
    >
      <form
        id={id}
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send(
            `/api/orders/${order.id}/transition`,
            {
              to: 'failed',
              code,
              reason: note.trim() || t(`occurrence.${code}`),
              expectedVersion: order.version,
            },
            t('exception.failDone'),
            order.courier?.id,
          );
        }}
      >
        <p>{t('exception.failText')}</p>
        <Select
          label={t('exception.reason')}
          value={code}
          onChange={(next) => setCode(next as Reason)}
          options={REASONS.map((reason) => ({ id: reason, label: t(`occurrence.${reason}`) }))}
        />
        <Field label={t('exception.note')}>
          {(f) => (
            <Input {...f} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
          )}
        </Field>
      </form>
    </Modal>
  );
}

function RescheduleForm({ order, onClose }: FormProps) {
  const { t } = useI18n();
  const { busy, send } = useSend(onClose);
  const [day, setDay] = useState<'today' | 'tomorrow'>('tomorrow');
  const [clock, setClock] = useState('12:00');
  const [problem, setProblem] = useState('');
  const id = useId();
  return (
    <Modal
      title={t('exception.rescheduleTitle', { label: order.label })}
      onClose={() => onClose(false)}
      footer={
        <>
          <Button onClick={() => onClose(false)}>{t('common.cancel')}</Button>
          <Button variant="primary" type="submit" form={id} disabled={busy}>
            {t('exception.reschedule')}
          </Button>
        </>
      }
    >
      <form
        id={id}
        className="flex flex-col gap-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const dueAt = dueFrom(day, clock, Date.now());
          if (dueAt === null) return setProblem(t('new.invalidTime'));
          if (dueAt <= Date.now()) return setProblem(t('error.past_due'));
          void send(
            `/api/orders/${order.id}/reschedule`,
            { dueAt, expectedVersion: order.version },
            t('exception.rescheduled'),
          );
        }}
      >
        <p>{t('exception.rescheduleText')}</p>
        <Segmented
          label={t('exception.day')}
          value={day}
          onChange={setDay}
          options={[
            { id: 'today', label: t('history.today') },
            { id: 'tomorrow', label: t('exception.tomorrow') },
          ]}
        />
        <Field label={t('exception.deadline')} error={problem || undefined}>
          {(f) => (
            <Input
              {...f}
              className="num"
              placeholder="HH:MM"
              maxLength={5}
              value={clock}
              onChange={(e) => {
                setClock(e.target.value);
                setProblem('');
              }}
            />
          )}
        </Field>
      </form>
    </Modal>
  );
}
