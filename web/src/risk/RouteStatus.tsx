import { useI18n } from '../i18n';
import { InfoTip } from '../ui/InfoTip';
import type { RiskRoute } from './types';

/**
 * Says only what the dispatcher needs to know about how good the numbers are; which service
 * answered and what it cannot do stays behind the info button.
 */
export function RouteStatus({ result }: { result: RiskRoute }) {
  const { t, locale } = useI18n();
  const estimated = result.traffic.source === 'hourly_model';
  if (!estimated && !result.degraded) return null;
  const factor = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(
    result.traffic.factor,
  );
  const has = (code: string) => result.warnings.includes(code);
  return (
    <div className="flex items-center gap-1 text-xs text-soft" data-testid="route-status">
      <span>{t(estimated ? 'risk.chip.traffic' : 'risk.chip.approximate')}</span>
      <InfoTip label={t('risk.info.label')}>
        {estimated && <p>{t('risk.info.hourly', { factor })}</p>}
        {has('engine_alternatives_only') && (
          <>
            <p>{t('risk.info.alternatives')}</p>
            <p>{t('risk.info.carOnly')}</p>
          </>
        )}
        {has('engine_blocks_only') && <p>{t('risk.info.blocksOnly')}</p>}
        {result.warnings.some((code) => code.startsWith('engine_failed_')) && (
          <p>{t('risk.info.fallback')}</p>
        )}
        {has('traffic_provider_unsupported') && <p>{t('risk.info.provider')}</p>}
        <p className="num text-soft">{t('risk.info.engine', { engine: result.engine })}</p>
      </InfoTip>
    </div>
  );
}
