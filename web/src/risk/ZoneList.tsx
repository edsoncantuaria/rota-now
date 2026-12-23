import { useI18n } from '../i18n';
import { sourceText, zoneName } from './bands';
import type { RiskZone } from './types';

/** The first zones of a list by name, source and score. */
export function ZoneList({
  title,
  zones,
  empty,
}: {
  title: string;
  zones: RiskZone[];
  empty?: string;
}) {
  const { t } = useI18n();
  if (zones.length === 0 && !empty) return null;
  return (
    <div className="text-xs">
      <p className="eyebrow">{title}</p>
      {zones.length === 0 && <p className="text-soft">{empty}</p>}
      <ul>
        {zones.slice(0, 6).map((zone) => (
          <li key={zone.id} className="flex justify-between gap-2">
            <span className="min-w-0 truncate">
              {zoneName(zone, t)}
              <span className="text-soft"> · {sourceText(zone.source, t)}</span>
              {zone.demo && <span className="text-warn-ink"> · {t('risk.demo')}</span>}
            </span>
            <span className="num shrink-0">{zone.score.toFixed(2)}</span>
          </li>
        ))}
      </ul>
      {zones.length > 6 && <p className="text-soft">{t('risk.more', { n: zones.length - 6 })}</p>}
    </div>
  );
}
