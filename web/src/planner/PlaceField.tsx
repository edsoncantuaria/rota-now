import { Check, LoaderCircle, MapPin, RotateCw, Search, Store } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../i18n';
import { searchAddress, type GeoResult } from '../lib/geocode';
import type { LatLng, StoreRef } from '../lib/types';
import { Button, Field, Input, Segmented, cx } from '../ui/base';

const SUGGEST_DELAY_MS = 500;

export type PlaceMode = 'type' | 'map' | 'mine';

/**
 * One address, one way of giving it at a time: typing (registered places and search), a click
 * on the map or the device's location. Switching keeps the point already chosen.
 */
export function PlaceField({
  label,
  text,
  located,
  approximate,
  picking,
  onText,
  onPick,
  onMap,
  mapSlot,
  onMine,
  initialMode = 'type',
  titled = false,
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
  /** Offers the map way; called when it is entered (true) or left (false). */
  onMap?: ((active: boolean) => void) | undefined;
  /** A map shown inside the field, when the field has no map of its own screen. */
  mapSlot?: ReactNode;
  /** Offers the device location. */
  onMine?: (() => void) | undefined;
  initialMode?: PlaceMode;
  /** A heading with the same words is already on screen; the label stays for screen readers. */
  titled?: boolean;
  error?: string | undefined;
  /** Registered places offered in the same list as the search results. */
  saved?: StoreRef[] | undefined;
}) {
  const { t, errorText } = useI18n();
  const [results, setResults] = useState<GeoResult[] | null>(null);
  const [problem, setProblem] = useState('');
  /** A search the provider could not answer; offered again, never a dead end. */
  const [failure, setFailure] = useState('');
  const [searching, setSearching] = useState(false);
  // Only the latest request may answer: typing, choosing or searching again outdates the rest.
  const request = useRef(0);
  const delay = useRef<number>(undefined);
  const [focused, setFocused] = useState(false);
  const typed = useRef(false);
  const [mode, setMode] = useState<PlaceMode>(initialMode);
  const labelId = useId();

  const forget = () => {
    request.current += 1;
    window.clearTimeout(delay.current);
    setResults(null);
    setProblem('');
    setFailure('');
    setSearching(false);
  };

  const run = async (query: string, suggest: boolean) => {
    const id = ++request.current;
    setFailure('');
    setSearching(true);
    try {
      const found = await searchAddress(query, suggest);
      if (id === request.current) setResults(found);
    } catch (error) {
      if (id === request.current) setFailure(errorText(error));
    }
    if (id === request.current) setSearching(false);
  };

  const change = (next: PlaceMode) => {
    setMode(next);
    forget();
    typed.current = false;
    if (next === 'mine') onMine?.();
    onMap?.(next === 'map');
  };

  useEffect(() => {
    const query = text.trim();
    if (!typed.current || query.length < 4) return;
    delay.current = window.setTimeout(() => void run(query, true), SUGGEST_DELAY_MS);
    return () => window.clearTimeout(delay.current);
  }, [text]);

  const search = () => {
    const query = text.trim();
    typed.current = false;
    forget();
    if (query.length < 4) setProblem(t('place.searchHint'));
    else void run(query, false);
  };

  const choose = (point: LatLng, name: string, rough = false) => {
    typed.current = false;
    forget();
    setFocused(false);
    onPick(point, name, rough);
  };

  const places =
    focused && !located
      ? (saved ?? []).filter((s) => s.name.toLowerCase().includes(text.trim().toLowerCase()))
      : [];
  const open = places.length > 0 || (results?.length ?? 0) > 0;
  const mapButton = onMap && (
    <Button className="!min-h-8" onClick={() => change('map')}>
      <MapPin size={14} aria-hidden="true" />
      {t('place.pickOnMap')}
    </Button>
  );

  return (
    <div
      className="min-w-0"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation();
          forget();
          setFocused(false);
        }
      }}
    >
      {(onMap || onMine) && (
        <>
          <p
            id={labelId}
            className={cx('mb-1 text-xs font-semibold text-soft', titled && 'sr-only')}
          >
            {label}
          </p>
          <Segmented
            label={t('place.how', { field: label })}
            className="mb-1.5"
            value={mode}
            onChange={change}
            options={[
              { id: 'type', label: t('place.type') },
              ...(onMap ? [{ id: 'map' as const, label: t('place.pickOnMap') }] : []),
              ...(onMine ? [{ id: 'mine' as const, label: t('place.mine') }] : []),
            ]}
          />
        </>
      )}
      {mode === 'type' ? (
        <Field label={label} hideLabel={!!(onMap || onMine)} error={error || problem || undefined}>
          {(field) => (
            <div className="flex gap-1">
              <Input
                {...field}
                value={text}
                autoComplete="off"
                enterKeyHint="search"
                className={cx(located && 'border-route/60')}
                placeholder={t('place.searchHint')}
                // Only the input opens the saved places: opening them because a result took
                // focus would move the list under the pointer and lose the click.
                onFocus={() => setFocused(true)}
                onChange={(e) => {
                  typed.current = true;
                  forget();
                  setFocused(true);
                  onText(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    search();
                  }
                }}
              />
              <Button
                className="shrink-0 !px-2.5"
                aria-label={t('place.searchFor', { field: label })}
                onClick={search}
              >
                <Search size={16} aria-hidden="true" />
                {t('common.search')}
              </Button>
            </div>
          )}
        </Field>
      ) : (
        <div className="rounded-[6px] border border-line p-2" data-testid={`place-${mode}`}>
          {located ? (
            <p className="flex items-start gap-1.5 text-[13px]">
              <Check size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-route" />
              <span className="min-w-0" data-testid="place-value">
                {text}
              </span>
            </p>
          ) : (
            !(error || problem) && (
              <p className="text-[13px] text-soft">
                {t(mode === 'map' ? 'place.picking' : 'place.reading')}
              </p>
            )
          )}
          {mode === 'map' && !mapSlot && located && (
            <Button
              variant="quiet"
              className="mt-1 !min-h-8"
              aria-pressed={picking}
              onClick={() => onMap?.(true)}
            >
              <MapPin size={14} />
              {t(picking ? 'place.picking' : 'place.again')}
            </Button>
          )}
          {mode === 'map' && mapSlot}
          {(error || problem) && (
            <p role="alert" className="mt-1 text-xs text-danger">
              {error || problem}
            </p>
          )}
        </div>
      )}
      {mode === 'type' && (
        <div aria-live="polite" data-testid="place-status">
          {searching && (
            <p className="mt-1 flex items-center gap-1.5 text-xs text-soft">
              <LoaderCircle size={14} aria-hidden="true" className="animate-spin" />
              {t('place.searching')}
            </p>
          )}
          {!searching && results?.length === 0 && (
            <div className="anim-pop mt-1 flex flex-wrap items-center gap-x-2">
              <p className="text-xs text-soft">{t('place.noResults')}</p>
              {mapButton}
            </div>
          )}
        </div>
      )}
      {mode === 'type' && failure && (
        <div
          role="alert"
          className="anim-pop mt-1 rounded-[6px] border border-danger px-2.5 py-1.5"
        >
          <p className="text-xs text-danger">{failure}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            <Button className="!min-h-8" onClick={search}>
              <RotateCw size={14} aria-hidden="true" />
              {t('common.retry')}
            </Button>
            {mapButton}
          </div>
        </div>
      )}
      {approximate && located && (
        <p className="mt-1 text-xs text-warn-ink" data-testid="approximate">
          {t('place.approximate')}
        </p>
      )}
      {open && (
        <ul className="anim-pop origin-top mt-1 max-h-56 divide-y divide-line overflow-y-auto rounded-[6px] border border-line bg-sheet">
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
