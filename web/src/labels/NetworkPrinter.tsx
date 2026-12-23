import { useState } from 'react';
import { useI18n } from '../i18n';
import { Button, Field, Input } from '../ui/base';
import { PRINTER_PORT, parsePrinter, savePrinter, testPrinter, type SavedPrinter } from './network';

/** Address of a network Zebra. It is saved only after the server reached it. */
export function NetworkPrinter({
  saved,
  onSaved,
}: {
  saved: SavedPrinter | null;
  onSaved: (printer: SavedPrinter) => void;
}) {
  const { t, errorText } = useI18n();
  const [host, setHost] = useState(saved?.host ?? '');
  const [port, setPort] = useState(String(saved?.port ?? PRINTER_PORT));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const test = async () => {
    const address = parsePrinter(host, port);
    if (!address) return setResult({ ok: false, text: t('error.printer_invalid') });
    setBusy(true);
    setResult(null);
    try {
      const printer = await testPrinter(address);
      savePrinter(printer);
      onSaved(printer);
      setResult({
        ok: true,
        text: printer.model
          ? t('label.netFound', { model: printer.model })
          : t('label.netConnected'),
      });
    } catch (error) {
      setResult({ ok: false, text: errorText(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-2"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void test();
      }}
    >
      <p className="eyebrow">{t('label.network')}</p>
      <div className="grid grid-cols-[1fr_84px] gap-2">
        <Field label={t('label.printerIp')}>
          {(f) => (
            <Input
              {...f}
              className="num"
              inputMode="decimal"
              placeholder="192.168.0.50"
              value={host}
              onChange={(e) => setHost(e.target.value)}
            />
          )}
        </Field>
        <Field label={t('label.printerPort')}>
          {(f) => (
            <Input
              {...f}
              className="num"
              inputMode="numeric"
              value={port}
              onChange={(e) => setPort(e.target.value)}
            />
          )}
        </Field>
      </div>
      <Button type="submit" disabled={busy || !host.trim()}>
        {busy ? t('label.testing') : t('label.test')}
      </Button>
      {result && (
        <p
          role={result.ok ? 'status' : 'alert'}
          data-testid="printer-test-result"
          className={result.ok ? 'text-xs text-soft' : 'text-xs text-danger'}
        >
          {result.text}
        </p>
      )}
    </form>
  );
}
