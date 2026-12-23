import { Info } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cx, useDismiss } from './base';

/** The longer explanation behind a short state, one press away. */
export function InfoTip({
  label,
  children,
  className = '',
  testId,
  align = 'start',
}: {
  /** Accessible name of the button and of the popover. */
  label: string;
  children: ReactNode;
  className?: string;
  testId?: string;
  /** Which edge of the button the popover lines up with; 'end' near the right of the screen. */
  align?: 'start' | 'end';
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  return (
    <div ref={ref} className={cx('relative inline-flex', className)} data-testid={testId}>
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-grid size-10 place-items-center rounded-[3px] text-soft hover:bg-wash hover:text-ink md:size-8"
      >
        <Info size={15} aria-hidden="true" />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={label}
          className={cx(
            'sheet anim-pop absolute bottom-full z-30 mb-1 flex w-64 origin-bottom flex-col gap-1.5 !bg-sheet p-3 text-left text-xs font-normal text-ink',
            align === 'end' ? 'right-0' : 'left-0',
          )}
        >
          {children}
        </div>
      )}
    </div>
  );
}
