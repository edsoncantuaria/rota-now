import type { ReactNode } from 'react';

/** Actions of a wizard step, always in reach at the bottom of the drawer. */
export function StepFooter({ problem, children }: { problem?: string; children: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 border-t border-line bg-sheet px-4 py-3">
      {problem && (
        <p role="alert" className="mb-2 text-[13px] text-danger">
          {problem}
        </p>
      )}
      <div className="flex gap-2">{children}</div>
    </div>
  );
}
