import { LocateFixed, Search } from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import type { LatLng, StoreRef } from '../lib/types';
import { Field, IconButton, Input, Select, cx } from '../ui/base';

interface Result extends LatLng {
  label: string;
}

/** Address input with provider search; the point can also come from a map click. */
export function PlaceField({
  label,
  text,
  located,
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
  picking?: boolean;
  onText: (text: string) => void;
  onPick: (point: LatLng, label: string) => void;
  onPickOnMap?: (() => void) | undefined;
  error?: string | undefined;
  /** Registered places offered above the address search. */
  saved?: StoreRef[] | undefined;
}) {
  const { t, errorText } = useI18n();
  const [results, setResults] = useState<Result[] | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const search = async () => {
    const q = text.trim();
    setProblem('');
    if (q.length < 4) {
      setProblem(t('place.searchHint'));
      return;
    }
    setBusy(true);
    try {
      const res = await api<{ results: Result[] }>(
        `/api/geocode?q=${encodeURIComponent(q.slice(0, 120))}`,
      );
      setResults(res.results);
      if (res.results.length === 0) setProblem(t('place.noResults'));
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="min-w-0"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && results) {
          event.stopPropagation();
          setResults(null);
        }
      }}
    >
      {saved && saved.length > 0 && (
        <div className="mb-1">
          <Select
            label={`${t('place.saved')}: ${label}`}
            value={saved.find((s) => s.name === text)?.id ?? ''}
            placeholder={t('place.saved')}
            options={saved.map((s) => ({ id: s.id, label: s.name }))}
            onChange={(id) => {
              const place = saved.find((s) => s.id === id);
              if (!place) return;
              setResults(null);
              onPick({ lat: place.lat, lng: place.lng }, place.name);
            }}
          />
        </div>
      )}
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
                setResults(null);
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
      {results && results.length > 0 && (
        <ul className="mt-1 divide-y divide-line rounded-[3px] border border-line bg-sheet">
          {results.map((r) => (
            <li key={`${r.lat},${r.lng},${r.label}`}>
              <button
                type="button"
                className="min-h-10 w-full px-2.5 py-1.5 text-left text-[13px] hover:bg-wash"
                onClick={() => {
                  onPick({ lat: r.lat, lng: r.lng }, r.label);
                  setResults(null);
                }}
              >
                {r.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
