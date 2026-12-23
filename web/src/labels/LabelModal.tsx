import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { readStored, store } from '../lib/prefs';
import { IconButton, Segmented } from '../ui/base';
import { Modal } from '../ui/overlay';
import { A4Panel } from './A4Panel';
import { LogoSection } from './LogoSection';
import { LabelPreview } from './Preview';
import { SheetView } from './SheetView';
import { ZebraPanel } from './ZebraPanel';
import { LABEL_MM, PAGE, perSheet, sheetBoxes } from './sheet';
import type { Label, LabelSelection, LabelSize } from './types';

const MAX_BATCH = 100;
const MODE_KEY = 'rotanow.labelmode';
type Mode = 'zebra' | 'a4';

function useLabels(selection: LabelSelection, size: LabelSize, revision: number) {
  const { t, locale, errorText } = useI18n();
  const [labels, setLabels] = useState<Label[] | null>(null);
  const [problem, setProblem] = useState('');
  const key = JSON.stringify(selection);

  useEffect(() => {
    let alive = true;
    setLabels(null);
    setProblem('');
    const body =
      'orderIds' in selection ? { orderIds: selection.orderIds.slice(0, MAX_BATCH) } : selection;
    api<{ labels: Label[] }>('/api/labels/batch', { body: { ...body, size, lang: locale } }).then(
      (res) => alive && setLabels(res.labels),
      (error) =>
        alive &&
        setProblem(
          error instanceof ApiError && error.status === 404 ? t('label.none') : errorText(error),
        ),
    );
    return () => {
      alive = false;
    };
  }, [key, size, locale, revision]);

  return { labels, problem };
}

function Pager({
  index,
  total,
  onChange,
}: {
  index: number;
  total: number;
  onChange: (index: number) => void;
}) {
  const { t } = useI18n();
  if (total < 2) return null;
  return (
    <div className="mt-2 flex items-center justify-center gap-2">
      <IconButton
        label={t('label.previous')}
        disabled={index === 0}
        onClick={() => onChange(index - 1)}
      >
        <ChevronLeft size={16} />
      </IconButton>
      <span className="num text-xs text-soft">
        {index + 1} / {total}
      </span>
      <IconButton
        label={t('label.next')}
        disabled={index === total - 1}
        onClick={() => onChange(index + 1)}
      >
        <ChevronRight size={16} />
      </IconButton>
    </div>
  );
}

/** Screen preview: one label for the Zebra, one whole sheet for A4. */
function Preview({ labels, size, mode }: { labels: Label[]; size: LabelSize; mode: Mode }) {
  const { t } = useI18n();
  const [index, setIndex] = useState(0);
  const sheets = sheetBoxes(size, labels.length);
  const total = mode === 'a4' ? sheets.length : labels.length;
  const at = Math.min(index, total - 1);
  return (
    <>
      {mode === 'a4' ? (
        <SheetView
          labels={labels.slice(at * perSheet(size))}
          boxes={sheets[at]!}
          title={t('label.sheet', { n: at + 1 })}
          className="mx-auto block h-auto w-full max-w-[340px] border border-line"
        />
      ) : (
        <LabelPreview
          label={labels[at]!}
          className={`mx-auto block h-auto w-full border border-line ${size === '100x150' ? 'max-w-[300px]' : 'max-w-[440px]'}`}
        />
      )}
      <Pager index={at} total={total} onChange={setIndex} />
    </>
  );
}

/** What the browser prints: one label per page of its own size, or A4 sheets to cut. */
function PrintOut({ labels, size, mode }: { labels: Label[]; size: LabelSize; mode: Mode }) {
  const [width, height] = mode === 'a4' ? [PAGE.width, PAGE.height] : LABEL_MM[size];
  return createPortal(
    <div className="print-labels">
      <style>{`@media print { @page { size: ${width}mm ${height}mm; margin: 0 } }`}</style>
      {mode === 'a4'
        ? sheetBoxes(size, labels.length).map((boxes, page) => (
            <SheetView
              key={page}
              labels={labels.slice(page * perSheet(size))}
              boxes={boxes}
              className="print-sheet"
            />
          ))
        : labels.map((label) => (
            <LabelPreview key={label.orderId} label={label} className="print-label" />
          ))}
    </div>,
    document.body,
  );
}

/** Label of one load or of a batch: on a Zebra, or on A4 to cut out. */
export function LabelModal({
  selection,
  canEdit,
  onClose,
}: {
  selection: LabelSelection;
  /** May change the company logo and name. */
  canEdit: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [mode, setMode] = useState<Mode>(() => (readStored(MODE_KEY) === 'a4' ? 'a4' : 'zebra'));
  const [size, setSize] = useState<LabelSize>('100x150');
  const [revision, setRevision] = useState(0);
  const { labels, problem } = useLabels(selection, size, revision);

  return (
    <Modal title={t('label.title')} onClose={onClose} width="max-w-3xl">
      <div className="grid gap-4 md:grid-cols-[1fr_280px]" data-testid="label-modal">
        <div className="order-2 min-w-0 self-start rounded-[3px] bg-wash p-3 md:order-1">
          {problem && (
            <p role="alert" className="text-danger">
              {problem}
            </p>
          )}
          {!problem && !labels && <p className="text-soft">{t('common.loading')}</p>}
          {labels && <Preview key={mode} labels={labels} size={size} mode={mode} />}
        </div>
        <div className="order-1 flex min-w-0 flex-col gap-3 md:order-2">
          <Segmented
            label={t('label.mode')}
            value={mode}
            onChange={(next) => {
              store(MODE_KEY, next);
              setMode(next);
            }}
            options={[
              { id: 'zebra', label: 'Zebra' },
              { id: 'a4', label: t('label.a4') },
            ]}
          />
          <Segmented
            label={t('label.size')}
            value={size}
            onChange={setSize}
            options={[
              { id: '100x150', label: '100 × 150 mm' },
              { id: '100x50', label: '100 × 50 mm' },
            ]}
          />
          {mode === 'a4' ? (
            <A4Panel labels={labels} size={size} />
          ) : (
            <ZebraPanel key={`${size}-${revision}`} labels={labels} size={size} />
          )}
          {labels?.length === 1 && (
            <p className="text-xs text-soft">
              {t('label.code')}{' '}
              <span className="num text-ink" data-testid="label-code">
                {labels[0]!.code}
              </span>
            </p>
          )}
          <LogoSection canEdit={canEdit} onChanged={() => setRevision((r) => r + 1)} />
        </div>
      </div>
      {labels && <PrintOut labels={labels} size={size} mode={mode} />}
    </Modal>
  );
}
