import { useI18n } from '../i18n';
import type { SendState } from './useSend';

export function SendStatus({ state, problem }: { state: SendState; problem: string }) {
  const { t } = useI18n();
  if (state === 'idle') return null;
  return (
    <p
      role={state === 'failed' ? 'alert' : 'status'}
      data-testid="print-status"
      className={state === 'failed' ? 'text-xs text-danger' : 'text-xs text-soft'}
    >
      {state === 'failed' ? problem : t(state === 'sending' ? 'label.sending' : 'label.sent')}
    </p>
  );
}
