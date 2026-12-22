import { useSyncExternalStore, type MouseEvent } from 'react';

const listeners = new Set<() => void>();
const emit = (): void => listeners.forEach((listener) => listener());

if (typeof window !== 'undefined') window.addEventListener('popstate', emit);

export function navigate(to: string, replace = false): void {
  history[replace ? 'replaceState' : 'pushState'](null, '', to);
  emit();
  if (!to.includes('#')) window.scrollTo(0, 0);
}

/** Path plus query, so screens that depend on the query re-render too. */
export function useAddress(): string {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => location.pathname + location.search,
  );
}

/** Client-side navigation for plain anchors, leaving modified clicks to the browser. */
export function onLink(event: MouseEvent<HTMLAnchorElement>): void {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  const url = new URL(event.currentTarget.href);
  navigate(url.pathname + url.search + url.hash);
}
