import { useSyncExternalStore } from 'react';
import { readStored, store } from '../lib/prefs';
import { en, type Dictionary, type Key } from './en';
import { es } from './es';
import { pt } from './pt';

export type { Key };
export const LOCALES = [
  { id: 'en', flag: 'us', name: 'English' },
  { id: 'pt-BR', flag: 'br', name: 'Português (Brasil)' },
  { id: 'es', flag: 'es', name: 'Español' },
] as const;
export type Locale = (typeof LOCALES)[number]['id'];

export const DICTIONARIES: Record<Locale, Dictionary> = { en, 'pt-BR': pt, es };

export function translate(
  locale: Locale,
  key: Key,
  values: Record<string, string | number> = {},
): string {
  return DICTIONARIES[locale][key].replace(/\{(\w+)\}/g, (all, name: string) =>
    name in values ? String(values[name]) : all,
  );
}

export const isKey = (key: string): key is Key => key in en;

const listeners = new Set<() => void>();
const saved = readStored('rotanow.locale');
let current: Locale = LOCALES.some((l) => l.id === saved) ? (saved as Locale) : 'en';
if (typeof document !== 'undefined') document.documentElement.lang = current;

export function setLocale(locale: Locale): void {
  current = locale;
  store('rotanow.locale', locale);
  document.documentElement.lang = locale;
  listeners.forEach((listener) => listener());
}

export function useI18n() {
  const locale = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
  const t = (key: Key, values?: Record<string, string | number>) => translate(locale, key, values);
  /** Message for an API error code, with a generic fallback. */
  const errorText = (error: unknown): string => {
    const code = (error as { code?: string } | null)?.code ?? 'unexpected';
    const key = `error.${code}`;
    return isKey(key) ? t(key) : t('error.unexpected');
  };
  return { t, locale, setLocale, errorText };
}
