/* Load size against vehicle capacity: the fields that declare it and the warning when it passes. */
import { TriangleAlert } from 'lucide-react';
import type { Excess } from '../../../src/domain/capacity';
import { parseDecimal } from '../../../src/domain/import-columns';
import { useI18n } from '../i18n';
import { cx, Field, Input } from './base';

export const formatMeasure = (value: number, locale: string): string =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(value);

/** "12 kg · 0,4 m³", showing only what was declared. */
export function measures(weight: number | null, volume: number | null, locale: string): string {
  const parts = [
    ...(weight === null ? [] : [`${formatMeasure(weight, locale)} kg`]),
    ...(volume === null ? [] : [`${formatMeasure(volume, locale)} m³`]),
  ];
  return parts.join(' · ') || '—';
}

/** Null = left empty; undefined = not a usable number. */
export function readMeasure(text: string, max: number): number | null | undefined {
  if (!text.trim()) return null;
  const value = parseDecimal(text);
  return value !== null && value > 0 && value <= max ? value : undefined;
}

export function MeasureField({
  label,
  value,
  error,
  onChange,
}: {
  label: string;
  value: string;
  error?: string | undefined;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label} error={error}>
      {(f) => (
        <Input
          {...f}
          className="num"
          inputMode="decimal"
          maxLength={10}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function OverCapacity({
  excess,
  className,
}: {
  excess: Excess | null | undefined;
  className?: string;
}) {
  const { t, locale } = useI18n();
  if (!excess) return null;
  const amounts = [
    ...(excess.weightKg ? [`+${formatMeasure(excess.weightKg, locale)} kg`] : []),
    ...(excess.volumeM3 ? [`+${formatMeasure(excess.volumeM3, locale)} m³`] : []),
  ].join(' · ');
  return (
    <span
      data-testid="over-capacity"
      className={cx('flex items-center gap-1.5 text-xs font-semibold text-warn-ink', className)}
    >
      <TriangleAlert size={14} aria-hidden="true" />
      {t('capacity.over', { amounts })}
    </span>
  );
}
