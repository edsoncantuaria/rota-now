import { ChevronLeft, ChevronRight, Download, Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { readStored, store } from '../lib/prefs';
import { Button, CopyButton, Field, IconButton, Input, Segmented } from '../ui/base';
import { Modal, useFeedback } from '../ui/overlay';
import { LogoSection } from './LogoSection';
import { LabelPreview } from './Preview';
import type { Label, LabelSelection, LabelSize } from './types';

const MAX_BATCH = 100;
const BRIDGE = 'http://127.0.0.1:9180';
const MM = { '100x150': [100, 150], '100x50': [100, 50] } as const;

/** Preview, download, copy and print of one label or of a batch. */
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
  const { t, locale, errorText } = useI18n();
  const { toast } = useFeedback();
  const [size, setSize] = useState<LabelSize>('100x150');
  const [labels, setLabels] = useState<Label[] | null>(null);
  const [index, setIndex] = useState(0);
  const [problem, setProblem] = useState('');
  const [printer, setPrinter] = useState(() => readStored('rotanow.printer') ?? '');
  const [bridge, setBridge] = useState(() => readStored('rotanow.bridge') ?? BRIDGE);
  const [revision, setRevision] = useState(0);
  const key = JSON.stringify(selection);

  useEffect(() => {
    let alive = true;
    setLabels(null);
    setProblem('');
    setIndex(0);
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

  const zpl = labels?.map((l) => l.zpl).join('') ?? '';
  const current = labels?.[index];

  const download = () => {
    const url = URL.createObjectURL(new Blob([zpl], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download =
      labels?.length === 1 ? `${labels[0]!.orderLabel}-${size}.zpl` : `labels-${size}.zpl`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const send = async () => {
    store('rotanow.printer', printer.trim());
    store('rotanow.bridge', bridge.trim());
    try {
      const response = await fetch(
        `${bridge.trim().replace(/\/+$/, '')}/print?printer=${encodeURIComponent(printer.trim())}`,
        { method: 'POST', headers: { 'content-type': 'text/plain' }, body: zpl },
      );
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        return toast(t('label.bridgeRefused', { code: data?.error ?? response.status }), 'bad');
      }
      toast(t('label.sent'));
    } catch {
      toast(t('label.bridgeOffline'), 'bad');
    }
  };

  const [width, height] = MM[size];

  return (
    <Modal title={t('label.title')} onClose={onClose} width="max-w-3xl">
      <div className="grid gap-4 md:grid-cols-[1fr_260px]" data-testid="label-modal">
        <div className="min-w-0 rounded-[3px] bg-wash p-3">
          {problem && (
            <p role="alert" className="text-danger">
              {problem}
            </p>
          )}
          {!problem && !current && <p className="text-soft">{t('common.loading')}</p>}
          {current && (
            <LabelPreview
              label={current}
              className={`mx-auto block h-auto w-full border border-line ${size === '100x150' ? 'max-w-[300px]' : 'max-w-[440px]'}`}
            />
          )}
          {labels && labels.length > 1 && (
            <div className="mt-2 flex items-center justify-center gap-2">
              <IconButton
                label={t('label.previous')}
                disabled={index === 0}
                onClick={() => setIndex((i) => i - 1)}
              >
                <ChevronLeft size={16} />
              </IconButton>
              <span className="num text-xs text-soft">
                {index + 1} / {labels.length}
              </span>
              <IconButton
                label={t('label.next')}
                disabled={index === labels.length - 1}
                onClick={() => setIndex((i) => i + 1)}
              >
                <ChevronRight size={16} />
              </IconButton>
            </div>
          )}
        </div>
        <div className="flex flex-col gap-3">
          <Segmented
            label={t('label.size')}
            value={size}
            onChange={setSize}
            options={[
              { id: '100x150', label: '100 × 150 mm' },
              { id: '100x50', label: '100 × 50 mm' },
            ]}
          />
          {current && (
            <p className="text-xs text-soft">
              {t('label.code')}{' '}
              <span className="num text-ink" data-testid="label-code">
                {current.code}
              </span>
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant="primary" disabled={!labels} onClick={() => window.print()}>
              <Printer size={16} />
              {t('label.browserPrint')}
            </Button>
            <Button disabled={!labels} onClick={download}>
              <Download size={16} />
              {t('label.download')}
            </Button>
            {labels && <CopyButton value={zpl} label={t('label.copy')} />}
          </div>
          <LogoSection canEdit={canEdit} onChanged={() => setRevision((r) => r + 1)} />
          <form
            className="flex flex-col gap-2 border-t border-line pt-3"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <p className="eyebrow">{t('label.zebra')}</p>
            <Field label={t('label.printerIp')}>
              {(f) => (
                <Input
                  {...f}
                  className="num"
                  placeholder="192.168.0.50"
                  value={printer}
                  onChange={(e) => setPrinter(e.target.value)}
                />
              )}
            </Field>
            <Field label={t('label.bridge')}>
              {(f) => (
                <Input
                  {...f}
                  className="num"
                  value={bridge}
                  onChange={(e) => setBridge(e.target.value)}
                />
              )}
            </Field>
            <Button type="submit" disabled={!labels || !printer.trim()}>
              {t('label.send')}
            </Button>
            <p className="text-xs text-soft">{t('label.bridgeHint')}</p>
          </form>
        </div>
      </div>
      {labels &&
        createPortal(
          <div className="print-labels">
            <style>{`@media print { @page { size: ${width}mm ${height}mm; margin: 0 } }`}</style>
            {labels.map((label) => (
              <LabelPreview key={label.orderId} label={label} className="print-label" />
            ))}
          </div>,
          document.body,
        )}
    </Modal>
  );
}
