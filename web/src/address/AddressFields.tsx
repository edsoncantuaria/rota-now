import { Check, LoaderCircle, LocateFixed, MapPin, RotateCw } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ADDRESS_MAX, searchQuery, type AddressKey } from '../../../src/domain/address-fields';
import { useI18n } from '../i18n';
import type { CepAddress } from '../lib/geocode';
import type { StoreRef } from '../lib/types';
import { Button, Field, Input, Segmented, cx } from '../ui/base';
import { CepField } from './CepField';
import { edit, isPinned, withPlace, withSuggestion, type AddressValue } from './model';
import { Suggestions } from './Suggestions';
import { useAddressSearch } from './useAddressSearch';

export type PlaceMode = 'type' | 'map' | 'mine';

const LAYOUT: { key: Exclude<AddressKey, 'cep'>; span: string }[] = [
  { key: 'street', span: 'col-span-6' },
  { key: 'houseNumber', span: 'col-span-2' },
  { key: 'complement', span: 'col-span-4' },
  { key: 'district', span: 'col-span-6' },
  { key: 'city', span: 'col-span-4' },
  { key: 'uf', span: 'col-span-2' },
  { key: 'reference', span: 'col-span-6' },
];

/**
 * One address: free fields that are always editable, and one way of pinning it at a time —
 * locating what was typed, a click on the map or the device's location.
 */
export function AddressFields<T extends AddressValue>({
  label,
  value,
  onChange,
  picking,
  onMap,
  mapSlot,
  onMine,
  titled = false,
  error,
  missing,
  saved,
}: {
  label: string;
  value: T;
  onChange: (next: T) => void;
  picking?: boolean;
  /** Offers the map way; called when it is entered (true) or left (false). */
  onMap?: ((active: boolean) => void) | undefined;
  /** A map shown inside the field, when the field has no map of its own screen. */
  mapSlot?: ReactNode;
  /** Offers the device location. */
  onMine?: (() => void) | undefined;
  /** A heading with the same words is already on screen; the label stays for screen readers. */
  titled?: boolean;
  error?: string | undefined;
  /** Required fields still empty. */
  missing?: Partial<Record<'street' | 'city', boolean>> | undefined;
  /** Registered places offered under the street, with the suggestions. */
  saved?: StoreRef[] | undefined;
}) {
  const { t } = useI18n();
  const [mode, setMode] = useState<PlaceMode>(value.fromMap ? 'map' : 'type');
  const [typing, setTyping] = useState(false);
  const [focused, setFocused] = useState(false);
  const labelId = useId();
  const fields = useRef<HTMLDivElement>(null);
  // Answers arrive later: they are applied to what is in the fields by then.
  const latest = useRef(value);
  latest.current = value;
  const change = (next: T) => {
    latest.current = next;
    onChange(next);
  };

  const query = [value.street, value.houseNumber, value.city].filter((p) => p.trim()).join(', ');
  const search = useAddressSearch(
    typing && mode === 'type' && value.street.trim().length >= 4 ? query : null,
  );
  const located = isPinned(value);
  useEffect(() => {
    if (located) setTyping(false);
  }, [located]);

  const switchTo = (next: PlaceMode) => {
    setMode(next);
    setTyping(false);
    search.forget();
    if (next === 'mine') onMine?.();
    onMap?.(next === 'map');
  };

  const locate = async () => {
    setTyping(false);
    const asked = searchQuery(latest.current);
    const found = await search.locate(asked);
    const now = latest.current;
    const first = found?.[0];
    if (!first || searchQuery(now) !== asked) return;
    change({
      ...now,
      lat: first.lat,
      lng: first.lng,
      district: now.district || (first.district ?? ''),
      uf: now.uf || (first.uf ?? ''),
      approximate: !!first.approximate,
      fromMap: false,
    });
  };

  const focusField = (key: AddressKey) =>
    fields.current?.querySelector<HTMLInputElement>(`[data-field="${key}"]`)?.focus();

  const fill = (found: CepAddress, keepFocus: boolean) => {
    const now = latest.current;
    search.forget();
    setTyping(false);
    change(
      edit(now, {
        cep: found.cep,
        street: found.street || now.street,
        district: found.district || now.district,
        city: found.city || now.city,
        uf: found.uf || now.uf,
      }),
    );
    // The number is the next thing to type; a city-wide code still lacks the street.
    if (keepFocus) window.setTimeout(() => focusField(found.street ? 'houseNumber' : 'street'), 0);
  };

  const places =
    focused && !located && mode === 'type'
      ? (saved ?? []).filter((s) =>
          s.name.toLowerCase().includes(value.street.trim().toLowerCase()),
        )
      : [];
  const nearby = onMap && (
    <Button className="!min-h-8" onClick={() => switchTo('map')}>
      <MapPin size={14} aria-hidden="true" />
      {t('address.markNearby')}
    </Button>
  );
  const canLocate = !!(value.street.trim() && value.city.trim());
  const requirement = (key: AddressKey): string | undefined => {
    if (key === 'street' && missing?.street && !value.street.trim()) return t('address.needStreet');
    if (key === 'city' && missing?.city && !value.city.trim()) return t('address.needCity');
    return undefined;
  };

  return (
    <div className="min-w-0" role="group" aria-label={label}>
      <p id={labelId} className={cx('mb-1 text-xs font-semibold text-soft', titled && 'sr-only')}>
        {label}
      </p>
      {(onMap || onMine) && (
        <Segmented
          label={t('place.how', { field: label })}
          className="mb-1.5 [&>button]:px-1.5 [&>button]:leading-tight [&>button]:whitespace-normal"
          value={mode}
          onChange={switchTo}
          options={[
            { id: 'type', label: t('place.type') },
            ...(onMap ? [{ id: 'map' as const, label: t('place.pickOnMap') }] : []),
            ...(onMine ? [{ id: 'mine' as const, label: t('place.mine') }] : []),
          ]}
        />
      )}
      {mode !== 'type' && (
        <div className="mb-1.5" data-testid={`place-${mode}`}>
          {!located && (
            <p className="text-[13px] text-soft">
              {t(mode === 'map' ? 'place.picking' : 'place.reading')}
            </p>
          )}
          {mode === 'map' && !mapSlot && located && (
            <Button
              variant="quiet"
              className="!min-h-8"
              aria-pressed={picking}
              onClick={() => onMap?.(true)}
            >
              <MapPin size={14} aria-hidden="true" />
              {t(picking ? 'place.picking' : 'place.again')}
            </Button>
          )}
          {mode === 'map' && mapSlot}
        </div>
      )}
      <div
        ref={fields}
        className="grid grid-cols-6 items-start gap-1.5"
        onKeyDown={(event) => {
          // Enter must not submit the surrounding form halfway through an address.
          if (event.key === 'Enter' && event.target instanceof HTMLInputElement)
            event.preventDefault();
        }}
      >
        <div className="col-span-6">
          <CepField
            value={value.cep}
            onDigits={(cep) => {
              search.forget();
              setTyping(false);
              change(edit(latest.current, { cep }));
            }}
            onFound={fill}
          />
        </div>
        {LAYOUT.map(({ key, span }) => (
          <div
            key={key}
            className={span}
            onBlur={(event) => {
              if (key === 'street' && !event.currentTarget.contains(event.relatedTarget))
                setFocused(false);
            }}
            onKeyDown={(event) => {
              if (key === 'street' && event.key === 'Escape' && (places.length || search.results)) {
                event.stopPropagation();
                search.forget();
                setTyping(false);
                setFocused(false);
              }
            }}
          >
            <Field label={t(`address.${key}`)} error={requirement(key)}>
              {(field) => (
                <Input
                  {...field}
                  data-field={key}
                  autoComplete="off"
                  maxLength={ADDRESS_MAX[key]}
                  value={value[key]}
                  // Only typing or focusing the input opens the list: opening it because a row
                  // took focus would move it under the pointer and lose the click.
                  onFocus={key === 'street' ? () => setFocused(true) : undefined}
                  onChange={(e) => {
                    const text = key === 'uf' ? e.target.value.toUpperCase() : e.target.value;
                    search.forget();
                    if (key === 'street') {
                      setTyping(true);
                      setFocused(true);
                    }
                    change(edit(latest.current, { [key]: text }));
                  }}
                />
              )}
            </Field>
            {key === 'street' && (
              <Suggestions
                places={places}
                results={search.results ?? []}
                onPlace={(place) => {
                  search.forget();
                  setTyping(false);
                  setFocused(false);
                  change(withPlace(latest.current, place));
                }}
                onResult={(result) => {
                  search.forget();
                  setTyping(false);
                  setFocused(false);
                  change(withSuggestion(latest.current, result));
                }}
              />
            )}
          </div>
        ))}
      </div>
      {mode === 'type' && !located && canLocate && !search.missed && !search.failure && (
        <Button className="mt-1.5 w-full" disabled={search.busy} onClick={() => void locate()}>
          <LocateFixed size={15} aria-hidden="true" />
          {t('address.locate')}
        </Button>
      )}
      {mode === 'type' && (
        <div aria-live="polite" data-testid="place-status">
          {search.busy && (
            <p className="mt-1 flex items-center gap-1.5 text-xs text-soft">
              <LoaderCircle size={14} aria-hidden="true" className="animate-spin" />
              {t('place.searching')}
            </p>
          )}
          {search.missed && !located && (
            <div className="anim-pop mt-1.5 rounded-[6px] border border-line px-2.5 py-2">
              <p className="mb-1.5 text-xs text-ink">{t('address.notOnMap')}</p>
              {nearby}
            </div>
          )}
        </div>
      )}
      {mode === 'type' && search.failure && !located && (
        <div
          role="alert"
          className="anim-pop mt-1.5 rounded-[6px] border border-danger px-2.5 py-1.5"
        >
          <p className="text-xs text-danger">{search.failure}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            <Button className="!min-h-8" onClick={() => void locate()}>
              <RotateCw size={14} aria-hidden="true" />
              {t('common.retry')}
            </Button>
            {nearby}
          </div>
        </div>
      )}
      {located && (
        <div
          className="anim-pop mt-1.5 flex items-start gap-1.5 rounded-[6px] border border-route/60 px-2.5 py-1.5 text-[13px]"
          data-testid="address-summary"
          aria-live="polite"
        >
          <Check size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-route" />
          <span className="min-w-0 break-words">
            <span className="block" data-testid="place-value">
              {value.text}
            </span>
            {value.reference && (
              <span className="block text-xs text-soft">
                {t('address.reference')}: {value.reference}
              </span>
            )}
            <span className="block text-xs text-route">
              {t(value.fromMap ? 'address.markedOnMap' : 'address.located')}
            </span>
            {value.approximate && (
              <span className="block text-xs text-warn-ink" data-testid="approximate">
                {t('place.approximate')}
              </span>
            )}
          </span>
        </div>
      )}
      {error && !located && (
        <p role="alert" className="mt-1 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
