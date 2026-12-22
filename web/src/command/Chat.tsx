import { Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import { formatClock } from '../lib/format';
import type { ChatMessage } from '../lib/types';
import { Button, cx, Input } from '../ui/base';
import { useFeedback } from '../ui/overlay';

/** One dispatch thread: per order (`/api/orders/:id`) or per shift (`/api/couriers/:id`). */
export function Chat({ base, tick, readOnly }: { base: string; tick: number; readOnly: boolean }) {
  const { t, errorText } = useI18n();
  const { toast } = useFeedback();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    let alive = true;
    api<{ messages: ChatMessage[]; unread: number }>(`${base}/messages`).then(
      (res) => {
        if (!alive) return;
        setMessages(res.messages);
        if (res.unread > 0 && !readOnly)
          void api(`${base}/messages/read`, { method: 'POST' }).catch(() => undefined);
      },
      (error) => alive && toast(errorText(error), 'bad'),
    );
    return () => {
      alive = false;
    };
  }, [base, tick]);

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages]);

  return (
    <div data-testid="chat">
      <ul
        ref={list}
        aria-live="polite"
        className="mb-2 flex max-h-44 flex-col gap-1.5 overflow-auto"
      >
        {messages.length === 0 && <li className="text-soft">{t('chat.empty')}</li>}
        {messages.map((m) => (
          <li
            key={m.id}
            className={cx(
              'max-w-[85%] rounded-[3px] border px-2.5 py-1.5',
              m.sender === 'dispatch'
                ? 'self-end border-route/40 bg-route/8'
                : 'self-start border-line bg-wash',
            )}
          >
            <span className="block text-[13px]">{m.body}</span>
            <span className="num block text-[10px] text-soft">
              {t(m.sender === 'dispatch' ? 'chat.dispatch' : 'chat.courier')} · {formatClock(m.at)}
            </span>
          </li>
        ))}
      </ul>
      {!readOnly && (
        <form
          className="flex gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            const body = draft.trim();
            if (!body || sending) return;
            setSending(true);
            try {
              const res = await api<{ message: ChatMessage }>(`${base}/messages`, {
                body: { body },
              });
              setMessages((current) =>
                current.some((m) => m.id === res.message.id) ? current : [...current, res.message],
              );
              setDraft('');
            } catch (error) {
              toast(errorText(error), 'bad');
            } finally {
              setSending(false);
            }
          }}
        >
          <Input
            aria-label={t('chat.placeholder')}
            placeholder={t('chat.placeholder')}
            value={draft}
            maxLength={1000}
            onChange={(e) => setDraft(e.target.value)}
          />
          <Button type="submit" disabled={!draft.trim() || sending} aria-label={t('chat.send')}>
            <Send size={16} />
          </Button>
        </form>
      )}
    </div>
  );
}
