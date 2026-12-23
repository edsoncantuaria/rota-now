import { Mic, Send, Square, Trash2 } from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import { formatClock } from '../lib/format';
import type { ChatMessage } from '../lib/types';
import { Button, cx, Input } from '../ui/base';
import { useFeedback } from '../ui/overlay';
import { AUDIO_MAX_MS, canRecord, startRecording, type Recorder } from './audio';
import { dayLabel } from './chat-days';

const length = (ms: number): string => {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** One thread of the last 7 days: per order (`/api/orders/:id`) or per driver (`/api/couriers/:id`). */
export function Chat({ base, tick, readOnly }: { base: string; tick: number; readOnly: boolean }) {
  const { t, locale, errorText } = useI18n();
  const { toast } = useFeedback();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [recorder, setRecorder] = useState<Recorder | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const live = useRef<Recorder | null>(null);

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

  // Leaving the thread releases the microphone.
  useEffect(() => () => live.current?.cancel(), [base]);

  const post = async (body: unknown): Promise<boolean> => {
    setSending(true);
    try {
      const res = await api<{ message: ChatMessage }>(`${base}/messages`, { body });
      setMessages((current) =>
        current.some((m) => m.id === res.message.id) ? current : [...current, res.message],
      );
      return true;
    } catch (error) {
      toast(errorText(error), 'bad');
      return false;
    } finally {
      setSending(false);
    }
  };

  const record = async (): Promise<void> => {
    try {
      const next = await startRecording();
      live.current = next;
      setElapsed(0);
      setRecorder(next);
    } catch {
      toast(t('chat.micDenied'), 'bad');
    }
  };

  const finish = async (keep: boolean): Promise<void> => {
    const current = live.current;
    live.current = null;
    setRecorder(null);
    if (!current) return;
    if (!keep) return current.cancel();
    const recording = await current.stop();
    if (recording) await post(recording);
  };

  useEffect(() => {
    if (!recorder) return;
    const started = Date.now();
    const timer = setInterval(() => {
      const ms = Date.now() - started;
      setElapsed(ms);
      if (ms >= AUDIO_MAX_MS) void finish(true);
    }, 250);
    return () => clearInterval(timer);
  }, [recorder]);

  const audioSrc = (id: string): string => `/api/chat/messages/${id}/audio`;
  let lastDay = '';

  return (
    <div data-testid="chat">
      <ul
        ref={list}
        aria-live="polite"
        className="mb-2 flex max-h-56 flex-col gap-1.5 overflow-auto"
      >
        {messages.length === 0 && <li className="text-soft">{t('chat.empty')}</li>}
        {messages.map((m) => {
          const day = dayLabel(m.at, Date.now(), locale, t('chat.today'), t('chat.yesterday'));
          const separator = day !== lastDay;
          lastDay = day;
          return (
            <Fragment key={m.id}>
              {separator && (
                <li
                  role="separator"
                  className="my-1 flex items-center gap-2 text-[11px] font-semibold text-soft before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line"
                >
                  {day}
                </li>
              )}
              <li
                className={cx(
                  'max-w-[85%] rounded-[3px] border px-2.5 py-1.5',
                  m.sender === 'dispatch'
                    ? 'self-end border-route/40 bg-route/8'
                    : 'self-start border-line bg-wash',
                )}
              >
                {m.kind === 'audio' ? (
                  <audio
                    controls
                    preload="none"
                    src={audioSrc(m.id)}
                    aria-label={`${t('chat.voice')} ${length(m.durationMs ?? 0)}`}
                    className="h-8 w-56 max-w-full"
                  />
                ) : (
                  <span className="block text-[13px]">{m.body}</span>
                )}
                <span className="num block text-[10px] text-soft">
                  {t(m.sender === 'dispatch' ? 'chat.dispatch' : 'chat.courier')} ·{' '}
                  {formatClock(m.at)}
                  {m.kind === 'audio' && ` · ${length(m.durationMs ?? 0)}`}
                </span>
              </li>
            </Fragment>
          );
        })}
      </ul>
      {!readOnly && recorder && (
        <div className="flex items-center gap-2" role="status">
          <Button type="button" onClick={() => void finish(false)} aria-label={t('common.cancel')}>
            <Trash2 size={16} />
          </Button>
          <span className="num flex-1 text-danger">
            {t('chat.recording')} {length(elapsed)}
          </span>
          <Button type="button" onClick={() => void finish(true)} aria-label={t('chat.send')}>
            <Square size={16} />
          </Button>
        </div>
      )}
      {!readOnly && !recorder && (
        <form
          className="flex gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            const body = draft.trim();
            if (!body || sending) return;
            if (await post({ body })) setDraft('');
          }}
        >
          <Input
            aria-label={t('chat.placeholder')}
            placeholder={t('chat.placeholder')}
            value={draft}
            maxLength={1000}
            onChange={(e) => setDraft(e.target.value)}
          />
          {canRecord() && !draft.trim() && (
            <Button
              type="button"
              disabled={sending}
              onClick={() => void record()}
              aria-label={t('chat.record')}
            >
              <Mic size={16} />
            </Button>
          )}
          <Button type="submit" disabled={!draft.trim() || sending} aria-label={t('chat.send')}>
            <Send size={16} />
          </Button>
        </form>
      )}
    </div>
  );
}
