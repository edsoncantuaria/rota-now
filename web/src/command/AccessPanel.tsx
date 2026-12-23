import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { Drawer, useFeedback, LoadFailed } from '../ui/overlay';
import { AccessRow, type AccessAction, type AccessEntry } from './AccessRow';

/** Credentialing board: who may use the app for this company, on which phone, and since when. */
export function AccessPanel({
  readOnly,
  tick,
  onClose,
  onCourier,
}: {
  readOnly: boolean;
  tick: number;
  onClose: () => void;
  onCourier: (id: string) => void;
}) {
  const { t, locale, errorText } = useI18n();
  const { toast, confirm } = useFeedback();
  const [entries, setEntries] = useState<AccessEntry[] | null>(null);
  const [version, setVersion] = useState(0);
  const [failure, setFailure] = useState('');

  useEffect(() => {
    api<{ couriers: AccessEntry[] }>('/api/couriers/access').then(
      (res) => {
        setEntries(res.couriers);
        setFailure('');
      },
      (error) => setFailure(errorText(error)),
    );
  }, [version, tick]);

  const decide = async (entry: AccessEntry, action: AccessAction) => {
    if (action === 'suspend' || action === 'revoke') {
      const yes = await confirm({
        title: t(`access.${action}Title`, { name: entry.name }),
        text: t(`access.${action}Text`),
        confirm: t(`access.${action}`),
      });
      if (!yes) return;
    }
    try {
      await api(`/api/couriers/${entry.id}/${action}`, { method: 'POST' });
      toast(t(`access.done.${action}`));
    } catch (error) {
      toast(errorText(error), 'bad');
    }
    setVersion((v) => v + 1);
  };

  return (
    <Drawer title={t('access.title')} eyebrow={t('access.eyebrow')} onClose={onClose}>
      <p className="border-b border-line px-4 py-2.5 text-xs text-soft">{t('access.lead')}</p>
      {failure && <LoadFailed message={failure} onRetry={() => setVersion((v) => v + 1)} />}
      {entries?.length === 0 && <p className="px-4 py-3 text-soft">{t('queue.emptyCouriers')}</p>}
      <ul className="stagger divide-y divide-line">
        {entries?.map((entry) => (
          <AccessRow
            key={`${entry.id}:${entry.state}`}
            entry={entry}
            readOnly={readOnly}
            when={(at) => (at ? formatDateTime(at, locale) : '—')}
            onDecide={(action) => void decide(entry, action)}
            onOpen={() => onCourier(entry.id)}
          />
        ))}
      </ul>
    </Drawer>
  );
}
