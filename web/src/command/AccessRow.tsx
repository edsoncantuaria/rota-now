import { ChevronDown, ChevronUp } from 'lucide';
import { useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import type { CourierState } from '../lib/types';
import { Button, cx } from '../ui/base';
import { StateIcon } from '../ui/StateIcon';

export type AccessAction = 'approve' | 'suspend' | 'reactivate' | 'revoke';

export interface AccessEntry {
  id: string;
  name: string;
  state: CourierState;
  deviceName: string;
  lastAccessAt: number | null;
}

interface HistoryEntry {
  id: string;
  action: string;
  actorName: string;
  at: number;
  detail: string;
}

const ACTIONS: Record<CourierState, AccessAction[]> = {
  invited: ['revoke'],
  pending: ['approve', 'revoke'],
  active: ['suspend', 'revoke'],
  suspended: ['reactivate', 'revoke'],
  revoked: [],
  removed: [],
};

const TONE: Record<CourierState, string> = {
  invited: 'text-soft',
  pending: 'text-warn-ink',
  active: 'text-route',
  suspended: 'text-warn-ink',
  revoked: 'text-danger',
  removed: 'text-soft',
};

export function AccessRow({
  entry,
  readOnly,
  when,
  onDecide,
  onOpen,
}: {
  entry: AccessEntry;
  readOnly: boolean;
  when: (at: number | null) => string;
  onDecide: (action: AccessAction) => void;
  onOpen: () => void;
}) {
  const { t, errorText } = useI18n();
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [failure, setFailure] = useState('');

  const toggleHistory = async () => {
    if (history) return setHistory(null);
    try {
      const res = await api<{ history: HistoryEntry[] }>(`/api/couriers/${entry.id}/history`);
      setHistory(res.history);
      setFailure('');
    } catch (error) {
      setFailure(errorText(error));
    }
  };

  return (
    <li className="px-4 py-3" data-testid="access-row">
      <div className="flex items-baseline justify-between gap-2">
        <button type="button" className="truncate text-left font-semibold" onClick={onOpen}>
          {entry.name}
        </button>
        <span className={cx('eyebrow shrink-0', TONE[entry.state])} data-testid="access-state">
          {t(`access.state.${entry.state}`)}
        </span>
      </div>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-xs">
        <dt className="text-soft">{t('access.device')}</dt>
        <dd className="truncate">{entry.deviceName || '—'}</dd>
        <dt className="text-soft">{t('access.lastAccess')}</dt>
        <dd className="num">{when(entry.lastAccessAt)}</dd>
      </dl>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {!readOnly &&
          ACTIONS[entry.state].map((action) => (
            <Button
              key={action}
              variant={action === 'approve' ? 'primary' : 'outline'}
              className={action === 'revoke' ? '!text-danger' : ''}
              onClick={() => onDecide(action)}
            >
              {t(`access.${action}`)}
            </Button>
          ))}
        <Button variant="quiet" aria-expanded={history !== null} onClick={toggleHistory}>
          {t('access.history')}
          <StateIcon icon={history !== null ? ChevronUp : ChevronDown} />
        </Button>
      </div>
      {failure && (
        <p role="alert" className="mt-1 text-xs text-danger">
          {failure}
        </p>
      )}
      {history && (
        <ol className="anim-rise mt-2 border-l border-line pl-3 text-xs">
          {history.map((item) => (
            <li key={item.id} className="py-0.5">
              <span className="num mr-2 text-soft">{when(item.at)}</span>
              {t(`access.log.${item.action}` as Parameters<typeof t>[0])}
              <span className="text-soft">
                {' · '}
                {item.actorName || t('access.byDriver')}
              </span>
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}
