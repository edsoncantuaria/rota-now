import { LocateFixed, MapPin, Search, Store } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { searchAddress, type GeoResult } from '../lib/geocode';
import type { LatLng, StoreRef } from '../lib/types';
import { Field, IconButton, Input, cx } from '../ui/base';

const SUGGEST_DELAY_MS = 500;

/**
 * The single address field: registered places, type-ahead, full search and a map click all
 * fill the same input.
 */
export function PlaceField({
  label,
  text,
  located,
  approximate,
  picking,
  onText,
  onPick,
  onPickOnMap,
  error,
  saved,
}: {
  label: string;
  text: string;
  located: boolean;
  /** The point is on the street, not at the typed number. */
  approximate?: boolean | undefined;
  picking?: boolean;
  onText: (text: string) => void;
  onPick: (point: LatLng, label: string, approximate: boolean) => void;
  onPickOnMap?: (() => void) | undefined;
  error?: string | undefined;
  /** Registered places offered in the same list as the search results. */
  saved?: StoreRef[] | undefined;
}) {
  const { t, errorText } = useI18n();
  const [results, setResults] = useState<GeoResult[] | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  const typed = useRef(false);

  useEffect(() => {
    const query = text.trim();
    if (!typed.current || query.length < 4) return;
    let stale = false;
    const timer = window.setTimeout(() => {
      searchAddress(query, true).then(
        (found) => !stale && found.length > 0 && setResults(found),
        (failure) => !stale && setProblem(errorText(failure)),
      );
    }, SUGGEST_DELAY_MS);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [text]);

  const search = async () => {
    const query = text.trim();
    typed.current = false;
    setProblem('');
    if (query.length < 4) {
      setProblem(t('place.searchHint'));
      return;
    }
    setBusy(true);
    try {
      const found = await searchAddress(query);
      setResults(found);
      if (found.length === 0) setProblem(t('place.noResults'));
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  const choose = (point: LatLng, name: string, rough = false) => {
    typed.current = false;
    setResults(null);
    setProblem('');
    setFocused(false);
    onPick(point, name, rough);
  };

  const places =
    focused && !located
      ? (saved ?? []).filter((s) => s.name.toLowerCase().includes(text.trim().toLowerCase()))
      : [];
  const open = places.length > 0 || (results?.length ?? 0) > 0;

  return (
    <div
      className="min-w-0"
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation();
          setResults(null);
          setFocused(false);
        }
      }}
    >
      <Field label={label} error={error || problem || undefined}>
        {(field) => (
          <div className="flex gap-1">
            <Input
              {...field}
              value={text}
              autoComplete="off"
              className={cx(located && 'border-route/60', picking && '!border-select')}
              placeholder={picking ? t('place.picking') : t('place.searchHint')}
              onChange={(e) => {
                typed.current = true;
                setResults(null);
                setProblem('');
                setFocused(true);
                onText(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void search();
                }
              }}
            />
            <IconButton
              label={`${t('common.search')}: ${label}`}
              className="!border-line"
              disabled={busy}
              onClick={search}
            >
              <Search size={16} />
            </IconButton>
            {onPickOnMap && (
              <IconButton
                label={`${t('place.pickOnMap')}: ${label}`}
                aria-pressed={picking}
                className={cx('!border-line', picking && '!border-select bg-select/10')}
                onClick={onPickOnMap}
              >
                <LocateFixed size={16} />
              </IconButton>
            )}
          </div>
        )}
      </Field>
      {approximate && located && (
        <p className="mt-1 text-xs text-warn-ink" data-testid="approximate">
          {t('place.approximate')}
        </p>
      )}
      {open && (
        <ul className="anim-rise mt-1 max-h-56 divide-y divide-line overflow-y-auto rounded-[6px] border border-line bg-sheet">
          {places.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className="flex min-h-10 w-full items-center gap-2 px-2.5 py-1.5 text-left text-[13px] hover:bg-wash"
                onClick={() => choose({ lat: s.lat, lng: s.lng }, s.name)}
              >
                <Store size={14} aria-hidden="true" className="shrink-0 text-route" />
                <span className="truncate">{s.name}</span>
              </button>
            </li>
          ))}
          {(results ?? []).map((r) => (
            <li key={`${r.lat},${r.lng},${r.label}`}>
              <button
                type="button"
                className="flex min-h-10 w-full items-center gap-2 px-2.5 py-1.5 text-left text-[13px] hover:bg-wash"
                onClick={() => choose({ lat: r.lat, lng: r.lng }, r.label, !!r.approximate)}
              >
                <MapPin size={14} aria-hidden="true" className="shrink-0 text-soft" />
                <span className="min-w-0">
                  {r.label}
                  {r.approximate && (
                    <span className="block text-xs text-warn-ink">{t('place.approximate')}</span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
