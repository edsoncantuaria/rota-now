import { Download, Upload } from 'lucide-react';
import { useState } from 'react';
import { isKey, useI18n } from '../i18n';
import { api } from '../lib/api';
import { CSV_TEMPLATES, decodeFile, detectFormat } from '../lib/import';
import { Button, buttonClass, cx, Field, inputClass, Segmented } from '../ui/base';
import { Modal, useFeedback } from '../ui/overlay';

interface Report {
  total: number;
  imported: number;
  errors: { row: number; field?: string; error: string }[];
  dryRun: boolean;
}

export function ImportOrders({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: () => void;
}) {
  const { t, locale, errorText } = useI18n();
  const { toast } = useFeedback();
  const [format, setFormat] = useState<'csv' | 'json'>('csv');
  const [data, setData] = useState('');
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async (dryRun: boolean) => {
    setBusy(true);
    try {
      const result = await api<Report>('/api/orders/import', { body: { format, data, dryRun } });
      setReport(result);
      if (!dryRun && result.imported > 0) {
        toast(t('import.done', { n: result.imported }));
        onImported();
      }
    } catch (error) {
      toast(errorText(error), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const ready = report?.dryRun ? report.imported : 0;
  /** Translated name of a field or error code; an unknown one is shown as sent. */
  const named = (group: 'import.fields' | 'import.errors', code: string): string => {
    const key = `${group}.${code}`;
    return isKey(key) ? t(key) : code;
  };

  return (
    <Modal
      title={t('import.title')}
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <Button disabled={!data.trim() || busy} onClick={() => send(true)}>
            {t('import.validate')}
          </Button>
          <Button variant="primary" disabled={!ready || busy} onClick={() => send(false)}>
            {ready ? t('import.run', { n: ready }) : t('import.runNone')}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-soft">{t('import.lead')}</p>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented
          label={t('import.title')}
          value={format}
          onChange={(v) => {
            setFormat(v);
            setReport(null);
          }}
          options={[
            { id: 'csv', label: 'CSV' },
            { id: 'json', label: 'JSON' },
          ]}
        />
        <label className={cx(buttonClass(), 'focus-within:outline-2 focus-within:outline-select')}>
          <Upload size={16} />
          {t('import.file')}
          <input
            type="file"
            accept=".csv,.json,text/csv,application/json"
            className="sr-only"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              const text = decodeFile(await file.arrayBuffer());
              setData(text);
              setFormat(detectFormat(file.name, text));
              setReport(null);
            }}
          />
        </label>
        <a
          className={buttonClass('quiet')}
          download="rotanow-orders-template.csv"
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(`\uFEFF${CSV_TEMPLATES[locale]}`)}`}
        >
          <Download size={16} />
          {t('import.template')}
        </a>
      </div>
      <Field label={t('import.data')}>
        {(f) => (
          <textarea
            {...f}
            rows={7}
            spellCheck={false}
            className={cx(inputClass, 'num resize-y py-2 !text-xs')}
            value={data}
            onChange={(e) => {
              setData(e.target.value);
              setReport(null);
            }}
          />
        )}
      </Field>
      {report && (
        <div className="mt-3" data-testid="import-report" aria-live="polite">
          <p className="font-semibold">
            {report.dryRun
              ? t('import.ready', { n: report.imported, total: report.total })
              : t('import.done', { n: report.imported })}
          </p>
          {report.errors.length > 0 && (
            <table className="mt-2 w-full text-left text-xs">
              <thead>
                <tr className="eyebrow border-b border-line">
                  <th className="py-1">{t('import.row')}</th>
                  <th>{t('import.field')}</th>
                  <th>{t('import.problem')}</th>
                </tr>
              </thead>
              <tbody>
                {report.errors.slice(0, 50).map((e, i) => (
                  <tr key={i} className="border-b border-line">
                    <td className="num py-1">{e.row}</td>
                    <td>{e.field ? named('import.fields', e.field) : '—'}</td>
                    <td className="text-danger">{named('import.errors', e.error)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </Modal>
  );
}
