import { Printer } from 'lucide-react';
import { useI18n } from '../i18n';
import { Button } from '../ui/base';
import { perSheet, sheetBoxes } from './sheet';
import type { Label, LabelSize } from './types';

export function A4Panel({ labels, size }: { labels: Label[] | null; size: LabelSize }) {
  const { t } = useI18n();
  const total = labels?.length ?? 0;
  return (
    <div className="flex flex-col gap-2" data-testid="a4-panel">
      <Button variant="primary" disabled={!labels} onClick={() => window.print()}>
        <Printer size={16} />
        {t('label.printA4')}
      </Button>
      {labels && (
        <p className="text-xs text-soft" data-testid="a4-summary">
          {total === 1
            ? t('label.a4One')
            : t('label.a4Many', {
                per: perSheet(size),
                total,
                sheets: sheetBoxes(size, total).length,
              })}
        </p>
      )}
      <p className="text-xs text-soft">{t('label.a4Hint')}</p>
    </div>
  );
}
