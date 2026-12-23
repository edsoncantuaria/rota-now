import { ShieldAlert } from 'lucide-react';
import { useI18n } from '../i18n';
import type { GpsSignal } from '../lib/types';

/** Why a driver's location is under suspicion. */
export function GpsBadges({ flags }: { flags: GpsSignal[] }) {
  const { t } = useI18n();
  if (flags.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1 pt-0.5">
      {flags.map((flag) => (
        <span
          key={flag}
          data-testid={`gps-${flag}`}
          className="anim-rise inline-flex items-center gap-1 rounded-[4px] border border-danger px-1.5 text-[11px] leading-5 font-semibold text-danger"
        >
          <ShieldAlert size={12} aria-hidden="true" />
          {t(`gps.${flag}`)}
        </span>
      ))}
    </span>
  );
}
