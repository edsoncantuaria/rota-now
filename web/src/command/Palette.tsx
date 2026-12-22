import { Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n, type Key } from '../i18n';
import { api } from '../lib/api';
import { cx } from '../ui/base';

export interface PaletteItem {
  id: string;
  group: Key;
  label: string;
  meta?: string;
  icon?: ReactNode;
  run: () => void;
}

interface Found {
  orders: { id: string; label: string; customer: string; address: string }[];
  couriers: { id: string; name: string; vehicle: string; state: string }[];
  stores: { id: string; name: string; address: string; lat: number; lng: number }[];
}

const fold = (value: string): string => value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function Palette({
  actions,
  recent,
  onOrder,
  onCourier,
  onStore,
  onClose,
}: {
  actions: PaletteItem[];
  recent: PaletteItem[];
  onOrder: (id: string) => void;
  onCourier: (id: string) => void;
  onStore: (place: { lat: number; lng: number; name: string }) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [cursor, setCursor] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    input.current?.focus();
    return () => previous?.focus();
  }, []);

  useEffect(() => {
    const q = query.trim();
    setCursor(0);
    if (!q) {
      setFound(null);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      api<Found>(`/api/search?q=${encodeURIComponent(q)}`).then(
        (res) => alive && setFound(res),
        () => undefined,
      );
    }, 120);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  const items = useMemo<PaletteItem[]>(() => {
    const needle = fold(query.trim());
    const matching = actions.filter((a) => !needle || fold(a.label).includes(needle));
    if (!needle) return [...matching, ...recent];
    return [
      ...(found?.orders ?? []).map((o) => ({
        id: `o-${o.id}`,
        group: 'palette.orders' as const,
        label: `${o.label} · ${o.customer}`,
        meta: o.address,
        run: () => onOrder(o.id),
      })),
      ...(found?.couriers ?? [])
        .filter((c) => c.state !== 'removed')
        .map((c) => ({
          id: `c-${c.id}`,
          group: 'palette.couriers' as const,
          label: c.name,
          run: () => onCourier(c.id),
        })),
      ...(found?.stores ?? []).map((s) => ({
        id: `s-${s.id}`,
        group: 'palette.stores' as const,
        label: s.name,
        meta: s.address,
        run: () => onStore(s),
      })),
      ...matching,
    ];
  }, [query, found, actions, recent]);

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  const choose = (item: PaletteItem | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 p-3 pt-[10vh]"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('palette.title')}
        className="sheet ticks anim-rise w-full max-w-xl !bg-sheet"
      >
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search size={17} aria-hidden="true" className="text-soft" />
          <input
            ref={input}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items[cursor] ? `palette-${items[cursor].id}` : undefined}
            aria-label={t('palette.placeholder')}
            placeholder={t('palette.placeholder')}
            className="min-h-12 w-full bg-transparent text-[15px] outline-none placeholder:text-soft"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setCursor((c) => (c + 1) % Math.max(1, items.length));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setCursor((c) => (c - 1 + items.length) % Math.max(1, items.length));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                choose(items[cursor]);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              } else if (e.key === 'Tab') e.preventDefault();
            }}
          />
          <kbd className="num rounded-[2px] border border-line px-1.5 text-[11px] text-soft">
            Esc
          </kbd>
        </div>
        <div
          ref={list}
          id="palette-list"
          role="listbox"
          aria-label={t('palette.title')}
          className="max-h-[55vh] overflow-auto p-1"
        >
          {items.length === 0 && <p className="p-4 text-soft">{t('palette.empty')}</p>}
          {items.map((item, index) => (
            <div key={item.id} role="presentation">
              {items[index - 1]?.group !== item.group && (
                <p className="eyebrow px-2.5 pt-2 pb-1" role="presentation">
                  {t(item.group)}
                </p>
              )}
              <div
                id={`palette-${item.id}`}
                role="option"
                aria-selected={index === cursor}
                onPointerMove={() => setCursor(index)}
                onClick={() => choose(item)}
                className={cx(
                  'flex min-h-10 items-center gap-2.5 rounded-[2px] px-2.5',
                  index === cursor && 'bg-wash ring-1 ring-line',
                )}
              >
                {item.icon}
                <span className="truncate font-medium">{item.label}</span>
                {item.meta && (
                  <span className="ml-auto max-w-[45%] truncate text-xs text-soft">
                    {item.meta}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
