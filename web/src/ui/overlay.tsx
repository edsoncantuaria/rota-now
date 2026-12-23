import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import { useExit } from './useExit';
import { Button, CloseButton, cx } from './base';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Focus trap, Escape to close and focus restore for dialogs. */
function useDialog(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const node = ref.current;
    const first =
      node?.querySelector<HTMLElement>('[data-autofocus]') ??
      node?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();
    const key = (event: KeyboardEvent) => {
      const dialogs = document.querySelectorAll('[aria-modal="true"]');
      if (dialogs[dialogs.length - 1] !== node) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close.current();
      }
      if (event.key !== 'Tab' || !node) return;
      const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => el.offsetParent !== null,
      );
      const start = items[0];
      const end = items[items.length - 1];
      if (event.shiftKey && document.activeElement === start) {
        event.preventDefault();
        end?.focus();
      } else if (!event.shiftKey && document.activeElement === end) {
        event.preventDefault();
        start?.focus();
      }
    };
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('keydown', key);
      previous?.focus();
    };
  }, []);
  return ref;
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  width = 'max-w-lg',
  role = 'dialog',
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
  role?: 'dialog' | 'alertdialog';
}) {
  const ref = useDialog(onClose);
  const id = useId();
  // A stray press outside must not throw away what was typed; X, Cancel and Esc still close.
  const typed = useRef(false);
  const backdrop = useRef<HTMLDivElement>(null);
  useExit(backdrop, 'modal');
  return createPortal(
    <div
      ref={backdrop}
      className="anim-fade fixed inset-0 z-50 flex items-end justify-center bg-black/45 md:items-center md:p-6"
      onPointerDown={(event) => event.target === event.currentTarget && !typed.current && onClose()}
    >
      <div
        ref={ref}
        role={role}
        onInput={() => (typed.current = true)}
        aria-modal="true"
        aria-labelledby={id}
        className={cx('sheet ticks anim-rise flex max-h-[92dvh] w-full flex-col !bg-sheet', width)}
      >
        <header className="flex items-center justify-between gap-3 border-b border-line py-2 pr-2 pl-5">
          <h2 id={id} className="text-lg font-bold">
            {title}
          </h2>
          <CloseButton onClick={onClose} />
        </header>
        <div className="min-h-0 flex-1 overflow-auto p-5">{children}</div>
        {footer && (
          <footer className="flex flex-wrap justify-end gap-2 border-t border-line p-3">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** A panel that could not load says why and offers to try again in place. */
export function LoadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-3 p-4" data-testid="load-failed">
      <p role="alert" className="min-w-0 flex-1">
        {message}
      </p>
      <Button onClick={onRetry}>{t('common.retry')}</Button>
    </div>
  );
}

/** Non-modal side sheet over the map (bottom sheet on small screens). */
export function Drawer({
  title,
  eyebrow,
  onClose,
  children,
  side = 'right',
  actions,
}: {
  title: ReactNode;
  eyebrow?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  side?: 'left' | 'right';
  actions?: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const id = useId();
  useExit(ref, side === 'left' ? 'drawer-left' : 'drawer-right');
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <aside
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-labelledby={id}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
      className={cx(
        'sheet ticks absolute z-20 flex flex-col !bg-sheet outline-none',
        side === 'left' ? 'anim-drawer-left' : 'anim-drawer',
        'inset-x-0 bottom-0 max-h-[76dvh] md:top-[128px] md:bottom-8 md:max-h-none md:w-[408px] lg:top-[76px]',
        side === 'right' ? 'md:right-4 md:left-auto' : 'md:right-auto md:left-4',
      )}
    >
      <header className="flex items-start justify-between gap-3 border-b border-line py-3 pr-2 pl-4">
        <div className="min-w-0">
          {eyebrow && <div className="eyebrow">{eyebrow}</div>}
          <h2 id={id} className="truncate text-lg leading-tight font-bold">
            {title}
          </h2>
        </div>
        <div className="flex items-center">
          {actions}
          <CloseButton onClick={onClose} />
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
    </aside>
  );
}

export function Section({
  title,
  children,
  extra,
}: {
  title: string;
  children: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <section className="border-b border-line px-4 py-3.5 last:border-b-0">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="eyebrow">{title}</h3>
        {extra}
      </div>
      {children}
    </section>
  );
}

interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'bad';
  leaving?: boolean;
}
interface Question {
  title: string;
  text: string;
  confirm: string;
  cancel?: string;
  resolve: (answer: boolean) => void;
}
interface Feedback {
  toast: (text: string, tone?: 'ok' | 'bad') => void;
  confirm: (question: Omit<Question, 'resolve'>) => Promise<boolean>;
}

const FeedbackContext = createContext<Feedback | null>(null);

export function useFeedback(): Feedback {
  const value = useContext(FeedbackContext);
  if (!value) throw new Error('FeedbackProvider missing');
  return value;
}

/** Stays 5 s (8 s for a failure) and waits while the pointer or focus is on it. */
function ToastCard({ toast, onClose }: { toast: Toast; onClose: (id: number) => void }) {
  const [held, setHeld] = useState(false);
  const { t } = useI18n();
  useEffect(() => {
    if (held || toast.leaving) return;
    const timer = window.setTimeout(() => onClose(toast.id), toast.tone === 'ok' ? 5000 : 8000);
    return () => window.clearTimeout(timer);
  }, [held, toast, onClose]);
  return (
    <div
      role={toast.tone === 'bad' ? 'alert' : 'status'}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className={cx(
        toast.leaving ? 'anim-toast-out' : 'anim-toast',
        'pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-[6px] border py-1 pr-1 pl-4 text-[13px] font-semibold shadow-lg',
        toast.tone === 'ok'
          ? 'border-ink bg-ink text-paper'
          : 'border-danger bg-danger text-danger-ink',
      )}
    >
      <span className="min-w-0 flex-1 py-1.5">{toast.text}</span>
      <button
        type="button"
        aria-label={t('common.dismiss')}
        className="grid size-10 shrink-0 place-items-center rounded-[4px] hover:opacity-70"
        onClick={() => onClose(toast.id)}
      >
        <X size={18} />
      </button>
    </div>
  );
}

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [question, setQuestion] = useState<Question | null>(null);
  const next = useRef(0);
  // The toast is marked first so it can leave the screen, then dropped.
  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.map((item) => (item.id === id ? { ...item, leaving: true } : item)));
    window.setTimeout(() => setToasts((list) => list.filter((item) => item.id !== id)), 160);
  }, []);
  const toast = useCallback((text: string, tone: 'ok' | 'bad' = 'ok') => {
    const id = (next.current += 1);
    setToasts((list) => [...list.slice(-2), { id, text, tone }]);
  }, []);
  const confirm = useCallback(
    (ask: Omit<Question, 'resolve'>) =>
      new Promise<boolean>((resolve) => setQuestion({ ...ask, resolve })),
    [],
  );
  const answer = (value: boolean) => {
    question?.resolve(value);
    setQuestion(null);
  };
  const [api] = useState(() => ({ toast, confirm }));
  return (
    <FeedbackContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        data-testid="toasts"
        className="pointer-events-none fixed inset-x-3 top-[124px] z-[100] flex flex-col items-center gap-2 lg:top-[76px]"
      >
        {toasts.map((item) => (
          <ToastCard key={item.id} toast={item} onClose={dismiss} />
        ))}
      </div>
      {question && (
        <Modal
          role="alertdialog"
          title={question.title}
          onClose={() => answer(false)}
          width="max-w-md"
          footer={
            <>
              <Button data-autofocus onClick={() => answer(false)}>
                {question.cancel ?? t('common.cancel')}
              </Button>
              <Button variant="danger" onClick={() => answer(true)}>
                {question.confirm}
              </Button>
            </>
          }
        >
          <p className="text-soft">{question.text}</p>
        </Modal>
      )}
    </FeedbackContext.Provider>
  );
}

export function StatusTag({ status }: { status: import('../lib/types').ShownStatus }) {
  const { t } = useI18n();
  const tone =
    status === 'late' || status === 'failed'
      ? 'border-danger text-danger'
      : status === 'delivered'
        ? 'border-route text-route'
        : status === 'pending'
          ? 'border-warn text-warn-ink'
          : status === 'canceled'
            ? 'border-line text-soft'
            : 'border-select text-select';
  return (
    <span
      className={cx(
        'inline-flex items-center rounded-[2px] border px-1.5 text-[11px] leading-5 font-semibold whitespace-nowrap',
        tone,
      )}
    >
      {t(`status.${status}`)}
    </span>
  );
}
