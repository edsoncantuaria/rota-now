import { PencilLine, Trash2, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import { formatClock, formatDateTime } from '../lib/format';
import type { LatLng } from '../lib/types';
import { Button, Field, IconButton, Input, Segmented } from '../ui/base';
import { InfoTip } from '../ui/InfoTip';
import { Drawer, Section, useFeedback } from '../ui/overlay';
import { BAND_COLORS, reasonText, sourceText } from './bands';
import type { ManualLevel, ManualZone, Provider, RiskEvent } from './types';

const MIN_POINTS = 3;

interface Sources {
  providers: Provider[];
  baseline: { collectedAt: string; periodFrom: string; periodTo: string } | null;
}

/** Zones drawn by the dispatcher, live events and where the data comes from. */
export function RiskPanel({
  admin,
  readOnly,
  layerOn,
  onLayer,
  drawing,
  onDrawing,
  tick,
  onShow,
  onClose,
  onChanged,
}: {
  /** Administrators are told when a source is waiting for its credentials. */
  admin: boolean;
  readOnly: boolean;
  layerOn: boolean;
  onLayer: (on: boolean) => void;
  /** Vertices clicked on the map; null while not drawing. */
  drawing: LatLng[] | null;
  onDrawing: (points: LatLng[] | null) => void;
  tick: number;
  onShow: (point: LatLng, name: string) => void;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t, locale, errorText } = useI18n();
  const day = (iso: string, parts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...parts, timeZone: 'UTC' }).format(new Date(iso));
  const { toast, confirm } = useFeedback();
  const [zones, setZones] = useState<ManualZone[]>([]);
  const [events, setEvents] = useState<RiskEvent[]>([]);
  const [sources, setSources] = useState<Sources | null>(null);
  const [name, setName] = useState('');
  const [level, setLevel] = useState<ManualLevel>('high');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const failed = (error: unknown) => toast(errorText(error), 'bad');
    api<{ manual: ManualZone[] }>('/api/risk/zones').then((r) => setZones(r.manual), failed);
    api<{ events: RiskEvent[] }>('/api/risk/events/active').then(
      (r) => setEvents(r.events),
      failed,
    );
  }, [version, tick]);

  useEffect(() => {
    api<Sources>('/api/risk/providers').then(setSources, () => undefined);
  }, []);

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
      setVersion((v) => v + 1);
      onChanged();
      return true;
    } catch (error) {
      toast(errorText(error), 'bad');
      return false;
    }
  };

  const save = async () => {
    if (name.trim().length < 2) return toast(t('risk.needName'), 'bad');
    if (!drawing || drawing.length < MIN_POINTS) return toast(t('risk.needPoints'), 'bad');
    const ring = [...drawing, drawing[0]!].map((p) => [p.lng, p.lat]);
    const saved = await run(() =>
      api('/api/risk/zones', {
        body: { name, level, geometry: { type: 'Polygon', coordinates: [ring] } },
      }),
    );
    if (saved) {
      setName('');
      onDrawing(null);
      toast(t('risk.zoneSaved'));
    }
  };

  const remove = async (zone: ManualZone) => {
    const yes = await confirm({
      title: t('risk.removeTitle', { name: zone.name }),
      text: t('risk.removeText'),
      confirm: t('common.remove'),
    });
    if (yes) await run(() => api(`/api/risk/zones/${zone.id}`, { method: 'DELETE' }));
  };

  return (
    <Drawer title={t('risk.title')} onClose={onClose}>
      <Section title={t('risk.layer')}>
        <label className="flex min-h-10 cursor-pointer items-center gap-2.5">
          <input
            type="checkbox"
            className="size-4 accent-[var(--route)]"
            checked={layerOn}
            onChange={(e) => onLayer(e.target.checked)}
          />
          {t('risk.showLayer')}
        </label>
        <p className="mt-1 text-xs text-soft">{t('risk.layerHint')}</p>
        <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs" data-testid="risk-legend">
          {(['free', 'attention', 'high', 'critical'] as const).map((band) => (
            <li key={band} className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2.5 rounded-[2px]"
                style={{ background: BAND_COLORS[band] }}
              />
              {t(`risk.band.${band}`)}
            </li>
          ))}
        </ul>
        <p className="mt-1.5 text-xs text-soft">{t('risk.layerMethod')}</p>
      </Section>

      <Section title={t('risk.manual')}>
        {zones.length === 0 && <p className="text-soft">{t('risk.manualEmpty')}</p>}
        <ul className="stagger divide-y divide-line">
          {zones.map((zone) => (
            <li key={zone.id} className="flex items-center gap-2 py-1.5">
              <button
                type="button"
                className="min-h-10 min-w-0 flex-1 text-left"
                onClick={() => {
                  const [lng, lat] = zone.geometry.coordinates[0]![0]![0]!;
                  onShow({ lat, lng }, zone.name);
                }}
              >
                <span className="block truncate font-semibold">{zone.name}</span>
                <span className="text-xs text-soft">{t(`risk.level.${zone.level}`)}</span>
              </button>
              {!readOnly && (
                <IconButton
                  label={`${t('common.remove')}: ${zone.name}`}
                  onClick={() => void remove(zone)}
                >
                  <Trash2 size={16} />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
        {!readOnly && !drawing && (
          <Button className="mt-2" onClick={() => onDrawing([])}>
            <PencilLine size={16} />
            {t('risk.draw')}
          </Button>
        )}
        {drawing && (
          <form
            className="mt-2 flex flex-col gap-2 border-t border-line pt-2"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <p role="status" className="rounded-[3px] border border-select p-2 text-[13px]">
              {t('risk.drawHint', { n: drawing.length })}
            </p>
            <Field label={t('common.name')}>
              {(f) => (
                <Input
                  {...f}
                  value={name}
                  maxLength={80}
                  onChange={(e) => setName(e.target.value)}
                />
              )}
            </Field>
            <Segmented
              label={t('risk.levelLabel')}
              value={level}
              onChange={setLevel}
              options={(['attention', 'high', 'block'] as const).map((id) => ({
                id,
                label: t(`risk.level.${id}`),
              }))}
            />
            <div className="flex flex-wrap gap-1.5">
              <Button variant="primary" type="submit">
                {t('risk.saveZone')}
              </Button>
              <Button
                disabled={drawing.length === 0}
                onClick={() => onDrawing(drawing.slice(0, -1))}
              >
                <Undo2 size={16} />
                {t('risk.undo')}
              </Button>
              <Button variant="quiet" onClick={() => onDrawing(null)}>
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        )}
      </Section>

      <Section title={t('risk.events')}>
        {events.length === 0 && <p className="text-soft">{t('risk.eventsEmpty')}</p>}
        <ul className="stagger divide-y divide-line">
          {events.map((event) => (
            <li key={event.id} className="py-2">
              <button
                type="button"
                className="min-h-8 w-full text-left"
                onClick={() => onShow(event, reasonText(event.category, t))}
              >
                <span className="block font-semibold">{reasonText(event.category, t)}</span>
                <span className="text-xs text-soft">
                  {sourceText(event.source, t)} ·{' '}
                  {t(event.confirmed ? 'risk.confirmed' : 'risk.unconfirmed')} ·{' '}
                  {t('risk.until', { time: formatClock(event.expiresAt) })}
                  {event.demo && ` · ${t('risk.demo')}`}
                </span>
              </button>
              {!readOnly && !event.confirmed && event.own && (
                <Button
                  className="mt-1"
                  onClick={() =>
                    run(() => api(`/api/risk/events/${event.id}/confirm`, { method: 'POST' }))
                  }
                >
                  {t('risk.confirmEvent')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Section>

      {sources && (
        <Section title={t('risk.sources')}>
          <p className="mb-1.5 text-xs text-soft" data-testid="source-reach">
            {t('risk.sourceReach')}
          </p>
          <ul className="text-[13px]">
            {sources.providers.map((p) => (
              <li key={p.id} className="flex justify-between gap-2 py-0.5">
                <span>
                  {sourceText(p.id, t)}{' '}
                  <span className="text-soft">· {[p.uf].flat().join(', ')}</span>
                  {p.enabled && p.lastSyncAt && (
                    <span className="block text-xs text-soft">
                      {t('risk.live.lastSync', { time: formatDateTime(p.lastSyncAt, locale) })}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-1 text-right text-soft">
                  {!p.enabled && admin && p.reason === 'missing_credentials' && (
                    <InfoTip label={t('risk.awaiting')} align="end">
                      <p>{t('risk.awaitingInfo')}</p>
                    </InfoTip>
                  )}
                  {p.error
                    ? t('risk.syncFailed')
                    : t(
                        p.enabled
                          ? 'risk.enabled'
                          : admin && p.reason === 'missing_credentials'
                            ? 'risk.awaiting'
                            : 'risk.disabled',
                      )}
                </span>
              </li>
            ))}
          </ul>
          {sources.baseline && (
            <p className="mt-2 text-xs text-soft">
              {t('risk.baseline', {
                from: day(sources.baseline.periodFrom, { month: '2-digit', year: 'numeric' }),
                to: day(sources.baseline.periodTo, { month: '2-digit', year: 'numeric' }),
                date: day(sources.baseline.collectedAt, {
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                }),
              })}
            </p>
          )}
        </Section>
      )}
    </Drawer>
  );
}
