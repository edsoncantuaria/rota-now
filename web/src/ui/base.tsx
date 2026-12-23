import { Check as CheckNode, ChevronDown, ChevronUp, Copy, Eye, EyeOff, Moon, Sun } from 'lucide';
import { Check, X } from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
} from 'react';
import { LOCALES, useI18n } from '../i18n';
import { api } from '../lib/api';
import { useTheme } from '../lib/prefs';
import { onLink } from '../lib/router';
import { StateIcon } from './StateIcon';

export const cx = (...parts: (string | false | null | undefined)[]): string =>
  parts.filter(Boolean).join(' ');

type Variant = 'primary' | 'outline' | 'quiet' | 'danger';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-route text-route-ink border-route hover:brightness-110',
  outline: 'bg-sheet text-ink border-line hover:border-ink',
  quiet: 'bg-transparent text-ink border-transparent hover:bg-wash',
  danger: 'bg-danger text-danger-ink border-danger hover:brightness-110',
};

export const buttonClass = (variant: Variant = 'outline', extra = ''): string =>
  cx(
    'inline-flex min-h-10 items-center justify-center gap-2 rounded-[3px] border px-3.5 text-[13px] font-semibold',
    'whitespace-nowrap transition-[transform,opacity] duration-150 active:translate-y-px disabled:opacity-45',
    VARIANTS[variant],
    extra,
  );

export function Button({
  variant = 'outline',
  className = '',
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type={type} className={buttonClass(variant, className)} {...rest} />;
}

export function IconButton({
  label,
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        'inline-grid size-10 shrink-0 place-items-center rounded-[3px] border border-transparent hover:bg-wash',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Field({
  label,
  hint,
  error,
  hideLabel = false,
  children,
}: {
  label: string;
  /** The label is already visible next to the field; it stays for screen readers. */
  hideLabel?: boolean;
  hint?: string;
  error?: string | undefined;
  children: (props: {
    id: string;
    'aria-invalid': boolean;
    'aria-describedby'?: string;
  }) => ReactNode;
}) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className={cx('text-xs font-semibold text-soft', hideLabel && 'sr-only')}>
        {label}
      </label>
      {children({
        id,
        'aria-invalid': !!error,
        ...(note ? { 'aria-describedby': `${id}-note` } : {}),
      })}
      {note && (
        <p id={`${id}-note`} className={cx('text-xs', error ? 'text-danger' : 'text-soft')}>
          {note}
        </p>
      )}
    </div>
  );
}

export const inputClass =
  'min-h-10 w-full min-w-0 rounded-[3px] border border-line bg-sheet px-3 text-[14px] text-ink placeholder:text-soft aria-[invalid=true]:border-danger';

export function Input({
  className = '',
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input className={cx(inputClass, className)} {...rest} />;
}

export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={visible ? 'text' : 'password'} className="pr-11" />
      <IconButton
        label={visible ? t('common.hidePassword') : t('common.showPassword')}
        className="absolute top-0 right-0"
        onClick={() => setVisible((v) => !v)}
      >
        <StateIcon icon={visible ? EyeOff : Eye} size={18} />
      </IconButton>
    </div>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className = '',
}: {
  label: string;
  value: T;
  options: { id: T; label: ReactNode }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cx('flex gap-1 rounded-[3px] bg-wash p-1', className)}
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={cx(
            'min-h-10 flex-1 rounded-[2px] px-3 text-[13px] font-semibold whitespace-nowrap md:min-h-8',
            value === option.id ? 'bg-sheet text-ink ring-1 ring-line' : 'text-soft hover:text-ink',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Closes a popover on outside press or Escape. */
export function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const press = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) close();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close();
      ref.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus();
    };
    document.addEventListener('pointerdown', press);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', press);
      document.removeEventListener('keydown', key, true);
    };
  }, [open, close]);
  return ref;
}

export function Select({
  label,
  value,
  options,
  onChange,
  placeholder = '',
  id,
}: {
  label: string;
  value: string;
  options: { id: string; label: string; meta?: string }[];
  onChange: (value: string) => void;
  placeholder?: string;
  id?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const current = options.find((o) => o.id === value);
  const move = (step: number) => {
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(at + step + items.length) % items.length]?.focus();
  };
  useEffect(() => {
    if (open)
      ref.current
        ?.querySelector<HTMLButtonElement>('[role="option"][aria-selected="true"], [role="option"]')
        ?.focus();
  }, [open, ref]);
  return (
    <div ref={ref} className="relative min-w-0">
      <button
        type="button"
        id={id}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${current?.label ?? placeholder}`}
        onClick={() => setOpen((v) => !v)}
        className={cx(inputClass, 'flex items-center justify-between gap-2 text-left')}
      >
        <span className={cx('truncate', !current && 'text-soft')}>
          {current?.label ?? placeholder}
        </span>
        <StateIcon icon={open ? ChevronUp : ChevronDown} />
      </button>
      {open && (
        <ul
          role="listbox"
          aria-label={label}
          className="sheet anim-pop absolute z-30 origin-top mt-1 max-h-56 w-full min-w-44 overflow-auto p-1"
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              move(1);
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault();
              move(-1);
            }
          }}
        >
          {options.map((option) => (
            <li key={option.id} role="presentation">
              <button
                type="button"
                role="option"
                aria-selected={option.id === value}
                onClick={() => {
                  onChange(option.id);
                  setOpen(false);
                }}
                className="flex min-h-10 w-full items-center justify-between gap-3 rounded-[2px] px-2.5 text-left hover:bg-wash"
              >
                <span className="truncate">{option.label}</span>
                {option.meta && (
                  <span className="num shrink-0 text-xs text-soft">{option.meta}</span>
                )}
                {option.id === value && <Check size={16} className="shrink-0 text-route" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function LanguagePicker({ className = '' }: { className?: string }) {
  const { t, locale, setLocale } = useI18n();
  return (
    <div role="group" aria-label={t('common.language')} className={cx('flex gap-0.5', className)}>
      {LOCALES.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-label={option.name}
          title={option.name}
          aria-pressed={locale === option.id}
          onClick={() => setLocale(option.id)}
          className={cx(
            'grid size-10 place-items-center rounded-[3px] border md:size-9',
            locale === option.id ? 'border-ink' : 'border-transparent opacity-55 hover:opacity-100',
          )}
        >
          <span aria-hidden="true" className={`fi fi-${option.flag} rounded-[1px]`} />
        </button>
      ))}
    </div>
  );
}

export function ThemeToggle() {
  const { t } = useI18n();
  const { theme, setTheme } = useTheme();
  return (
    <IconButton
      label={t('theme.toggle')}
      onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
    >
      <StateIcon icon={theme === 'dark' ? Sun : Moon} size={18} />
    </IconButton>
  );
}

/** Without an explicit target the logo goes home: the board when signed in. */
export function Logo({ href, compact = false }: { href?: string; compact?: boolean }) {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    if (href) return;
    let alive = true;
    api<{ signedIn: boolean }>('/api/auth/session').then(
      (session) => alive && setSignedIn(session.signedIn),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [href]);
  return (
    <a
      href={href ?? (signedIn ? '/app' : '/')}
      onClick={onLink}
      aria-label="RotaNow"
      className="flex min-h-10 shrink-0 items-center gap-2"
    >
      <img src="/favicon.svg" alt="" width={26} height={26} />
      {!compact && (
        <span className="font-display text-[17px] font-bold tracking-tight">
          Rota<span className="text-route">Now</span>
        </span>
      )}
    </a>
  );
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const { t } = useI18n();
  const [done, setDone] = useState(false);
  return (
    <Button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          window.setTimeout(() => setDone(false), 1600);
        } catch {
          setDone(false);
        }
      }}
    >
      <StateIcon icon={done ? CheckNode : Copy} />
      <span aria-live="polite">{done ? t('common.copied') : label}</span>
    </Button>
  );
}

export function CloseButton({ onClick }: { onClick: () => void }) {
  const { t } = useI18n();
  return (
    <IconButton label={t('common.close')} onClick={onClick}>
      <X size={18} />
    </IconButton>
  );
}
