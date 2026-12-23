import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { composeAddress, partsOf, type AddressParts } from '../../../src/domain/address-fields';
import { emptyAddress, fromRecord, isPinned, type AddressValue } from '../address/model';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import type { LatLng, PlaceKind } from '../lib/types';
import { PointPicker } from './PointPicker';
import { Button, cx, Field, IconButton, Input, Segmented, Select } from '../ui/base';
import { Drawer, LoadFailed, Section, useFeedback } from '../ui/overlay';

interface StoreFull extends LatLng, Partial<AddressParts> {
  id: string;
  name: string;
  address: string;
  active: boolean;
  kind: PlaceKind;
  windows: { id: string; weekday: number; startMinute: number; endMinute: number }[];
}

const KINDS: PlaceKind[] = ['store', 'depot', 'fixed'];

const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const minutesOf = (value: string): number | null => {
  const match = /^([01]?\d|2[0-4]):([0-5]\d)$/.exec(value.trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

export function StoresPanel({
  readOnly,
  onClose,
  onChanged,
}: {
  readOnly: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t, locale, errorText } = useI18n();
  const { toast, confirm } = useFeedback();
  const [stores, setStores] = useState<StoreFull[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState('');
  const [place, setPlace] = useState<AddressValue>(emptyAddress);
  const [kind, setKind] = useState<PlaceKind>('store');
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [window_, setWindow] = useState({ weekday: '1', from: '09:00', to: '18:00' });
  const [version, setVersion] = useState(0);
  const [failure, setFailure] = useState('');
  const weekdays = Array.from({ length: 7 }, (_, day) =>
    new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(
      Date.UTC(2023, 0, 1 + day),
    ),
  );

  useEffect(() => {
    api<{ stores: StoreFull[] }>('/api/stores').then(
      (res) => {
        setStores(res.stores);
        setLoaded(true);
        setFailure('');
      },
      (e) => setFailure(errorText(e)),
    );
  }, [version]);

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
      setVersion((v) => v + 1);
      onChanged();
    } catch (error) {
      toast(errorText(error), 'bad');
    }
  };

  const reset = () => {
    setEditing(null);
    setName('');
    setPlace(emptyAddress());
    setKind('store');
  };

  const edit = (store: StoreFull) => {
    setEditing(store.id);
    setName(store.name);
    setPlace(fromRecord(store));
    setKind(store.kind);
  };

  const remove = async (store: StoreFull) => {
    const yes = await confirm({
      title: t('stores.removeTitle', { name: store.name }),
      text: t('stores.removeText'),
      confirm: t('common.remove'),
    });
    if (!yes) return;
    if (editing === store.id) reset();
    await run(() => api(`/api/stores/${store.id}`, { method: 'DELETE' }));
  };

  return (
    <Drawer title={t('stores.title')} onClose={onClose}>
      {failure && <LoadFailed message={failure} onRetry={() => setVersion((v) => v + 1)} />}
      {loaded && !failure && stores.length === 0 && (
        <p className="border-b border-line px-4 py-5 text-soft" data-testid="stores-empty">
          {t('stores.empty')}
        </p>
      )}
      <ul className="stagger divide-y divide-line border-b border-line">
        {stores.map((store) => (
          <li key={store.id} className="px-4 py-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className={cx('font-semibold', !store.active && 'text-soft line-through')}>
                  {store.name}
                </p>
                <p className="truncate text-xs text-soft">
                  {t(`stores.kind.${store.kind}`)} · {store.address}
                </p>
              </div>
              <span className="eyebrow">
                {t(store.active ? 'stores.active' : 'stores.inactive')}
              </span>
            </div>
            <div className="mt-2 flex gap-1.5">
              <Button
                aria-expanded={open === store.id}
                onClick={() => setOpen((v) => (v === store.id ? null : store.id))}
              >
                {t('stores.windows')} <span className="num">{store.windows.length}</span>
              </Button>
              {!readOnly && (
                <Button
                  variant="quiet"
                  onClick={() =>
                    run(() =>
                      api(`/api/stores/${store.id}`, {
                        method: 'PATCH',
                        body: { active: !store.active },
                      }),
                    )
                  }
                >
                  {t(store.active ? 'stores.deactivate' : 'stores.activate')}
                </Button>
              )}
              {!readOnly && (
                <span className="ml-auto flex gap-1">
                  <IconButton
                    label={`${t('common.edit')}: ${store.name}`}
                    onClick={() => edit(store)}
                  >
                    <Pencil size={16} />
                  </IconButton>
                  <IconButton
                    label={`${t('common.remove')}: ${store.name}`}
                    onClick={() => void remove(store)}
                  >
                    <Trash2 size={16} />
                  </IconButton>
                </span>
              )}
            </div>
            {open === store.id && (
              <div className="mt-2">
                <ul>
                  {store.windows.map((w) => (
                    <li key={w.id} className="flex items-center justify-between">
                      <span className="num">
                        {weekdays[w.weekday]} {clock(w.startMinute)}–{clock(w.endMinute)}
                      </span>
                      {!readOnly && (
                        <IconButton
                          label={t('common.remove')}
                          onClick={() =>
                            run(() =>
                              api(`/api/stores/${store.id}/windows/${w.id}`, { method: 'DELETE' }),
                            )
                          }
                        >
                          <Trash2 size={16} />
                        </IconButton>
                      )}
                    </li>
                  ))}
                </ul>
                {!readOnly && (
                  <form
                    className="mt-1 grid grid-cols-[1fr_72px_72px_auto] items-end gap-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const start = minutesOf(window_.from);
                      const end = minutesOf(window_.to);
                      if (start === null || end === null || end <= start)
                        return toast(t('new.invalidTime'), 'bad');
                      void run(() =>
                        api(`/api/stores/${store.id}/windows`, {
                          body: {
                            weekday: Number(window_.weekday),
                            startMinute: start,
                            endMinute: end,
                          },
                        }),
                      );
                    }}
                  >
                    <Select
                      label={t('stores.weekday')}
                      value={window_.weekday}
                      onChange={(weekday) => setWindow((w) => ({ ...w, weekday }))}
                      options={weekdays.map((label, i) => ({ id: String(i), label }))}
                    />
                    <Input
                      aria-label={t('stores.from')}
                      className="num"
                      maxLength={5}
                      value={window_.from}
                      onChange={(e) => setWindow((w) => ({ ...w, from: e.target.value }))}
                    />
                    <Input
                      aria-label={t('stores.to')}
                      className="num"
                      maxLength={5}
                      value={window_.to}
                      onChange={(e) => setWindow((w) => ({ ...w, to: e.target.value }))}
                    />
                    <IconButton
                      label={t('stores.addWindow')}
                      type="submit"
                      className="!border-line"
                    >
                      <Plus size={16} />
                    </IconButton>
                  </form>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {!readOnly && (
        <Section title={t(editing ? 'stores.edit' : 'stores.new')}>
          <form
            className="flex flex-col gap-2"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim().length < 2) return toast(t('auth.field.invalid'), 'bad');
              if (!isPinned(place)) return toast(t('new.needPin'), 'bad');
              void run(async () => {
                await api(editing ? `/api/stores/${editing}` : '/api/stores', {
                  method: editing ? 'PATCH' : 'POST',
                  body: {
                    name,
                    ...partsOf(place),
                    address: place.street ? composeAddress(place) : place.text,
                    kind,
                    lat: place.lat,
                    lng: place.lng,
                  },
                });
                reset();
              });
            }}
          >
            <Segmented
              label={t('stores.kindLabel')}
              value={kind}
              onChange={setKind}
              options={KINDS.map((id) => ({ id, label: t(`stores.kind.${id}`) }))}
            />
            <Field label={t('common.name')}>
              {(f) => <Input {...f} value={name} onChange={(e) => setName(e.target.value)} />}
            </Field>
            <PointPicker
              key={editing ?? 'new'}
              label={t('common.address')}
              value={place}
              onChange={setPlace}
            />
            <div className="flex gap-1.5">
              <Button type="submit" className="flex-1">
                {t(editing ? 'common.save' : 'common.add')}
              </Button>
              {editing && (
                <Button variant="quiet" onClick={reset}>
                  {t('common.cancel')}
                </Button>
              )}
            </div>
          </form>
        </Section>
      )}
    </Drawer>
  );
}
