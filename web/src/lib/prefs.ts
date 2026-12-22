import { useEffect, useState, useSyncExternalStore } from 'react';

export type ThemeChoice = 'light' | 'dark' | 'system';

export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode: the preference lasts for this visit only.
  }
}

const listeners = new Set<() => void>();
let choice = (readStored('rotanow.theme') as ThemeChoice | null) ?? 'light';
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

const resolved = (): 'light' | 'dark' =>
  choice === 'system' ? (media?.matches ? 'dark' : 'light') : choice;

function apply(): void {
  document.documentElement.dataset.theme = resolved();
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', resolved() === 'dark' ? '#0B0F14' : '#F6F6F3');
  listeners.forEach((listener) => listener());
}
media?.addEventListener('change', apply);

export function setTheme(next: ThemeChoice): void {
  choice = next;
  store('rotanow.theme', next);
  apply();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, resolved);
  const selected = useSyncExternalStore(subscribe, () => choice);
  return { theme, choice: selected, setTheme };
}

export function useStoredFlag(key: string, initial: boolean) {
  const [value, setValue] = useState(() => {
    const saved = readStored(key);
    return saved === null ? initial : saved === '1';
  });
  useEffect(() => store(key, value ? '1' : '0'), [key, value]);
  return [value, setValue] as const;
}
