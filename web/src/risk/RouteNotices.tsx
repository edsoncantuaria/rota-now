/* What a comparison has to admit before anyone trusts it: coverage, sources and cameras. */
import { TriangleAlert } from 'lucide-react';
import { useI18n } from '../i18n';
import { formatDateTime } from '../lib/format';
import { sourceText } from './bands';
import type { LiveSource, RiskRoute } from './types';

/** Shown whenever the lower-risk option may not be called safe. */
export function RouteAlert({ result }: { result: RiskRoute }) {
  const { t } = useI18n();
  if (result.label === 'safe') return null;
  const title =
    result.coverage === 'none'
      ? t('risk.alert.none')
      : result.coverage === 'partial'
        ? t('risk.alert.partial')
        : t('risk.alert.lowest');
  return (
    <div
      role="alert"
      data-testid="route-alert"
      className="rounded-[3px] border border-warn p-2.5 text-[13px] text-warn-ink"
    >
      <p className="flex items-center gap-1.5 font-semibold">
        <TriangleAlert size={16} aria-hidden="true" className="shrink-0" />
        {title}
      </p>
      {result.coverage === 'none' && <p className="mt-1">{t('risk.alert.noneText')}</p>}
      {result.coverage === 'partial' && <p className="mt-1">{t('risk.alert.partialText')}</p>}
      {result.degraded && <p className="mt-1">{t('risk.alert.degraded')}</p>}
      {result.sources.historyOnlyStops ? (
        <p className="mt-1">{t('risk.alert.historyOnly')}</p>
      ) : (
        !result.sources.watchesRoute && <p className="mt-1">{t('risk.alert.live')}</p>
      )}
    </div>
  );
}

function useLiveText(): (source: LiveSource) => string {
  const { t } = useI18n();
  return (source) =>
    source.status === 'off' && source.reason === 'missing_credentials'
      ? t('risk.live.noCredentials')
      : t(`risk.live.${source.status}`);
}

export function SourceStatus({ result }: { result: RiskRoute }) {
  const { t, locale } = useI18n();
  const statusText = useLiveText();
  const { live, liveAreas, lastSyncAt, baseline } = result.sources;
  return (
    <div className="text-xs text-soft" data-testid="route-sources">
      <p className="eyebrow">{t('risk.sources')}</p>
      <ul>
        {live.map((source) => (
          <li key={source.id}>
            {sourceText(source.id, t)}: {statusText(source)}
            {liveAreas.length > 0 && ` · ${t('risk.live.areas', { areas: liveAreas.join(', ') })}`}
            {source.truncated && <span className="block">{t('risk.live.truncated')}</span>}
          </li>
        ))}
      </ul>
      <p data-testid="last-sync">
        {lastSyncAt
          ? t('risk.live.lastSync', { time: formatDateTime(lastSyncAt, locale) })
          : t('risk.live.never')}
      </p>
      <p>
        {baseline
          ? t('risk.fixedBase', {
              from: baseline.periodFrom,
              to: baseline.periodTo,
              year: baseline.limitsYear ?? '—',
            })
          : t('risk.fixedBaseOff')}
      </p>
    </div>
  );
}

export function CameraNotice({ result }: { result: RiskRoute }) {
  const { t } = useI18n();
  const { items, collectedAt } = result.speed_cameras;
  const count = (route: 'safe' | 'fast') => items.filter((c) => c.on.includes(route)).length;
  if (!collectedAt) return <p className="text-xs text-soft">{t('risk.cameras.noBase')}</p>;
  return (
    <div className="text-xs" data-testid="route-cameras">
      <p className={items.length > 0 ? 'text-warn-ink' : 'text-soft'}>
        {items.length > 0
          ? t('risk.cameras.near', { safe: count('safe'), fast: count('fast') })
          : t('risk.cameras.none')}
      </p>
      <p className="text-soft">
        <a
          className="underline"
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('risk.cameras.attribution', { date: collectedAt })}
        </a>
      </p>
    </div>
  );
}
