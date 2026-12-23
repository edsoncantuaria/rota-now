import { ChevronDown, ChevronUp } from 'lucide';
import { Download, Printer, Search } from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '../i18n';
import { Button, CopyButton } from '../ui/base';
import { StateIcon } from '../ui/StateIcon';
import { NetworkPrinter } from './NetworkPrinter';
import { SendStatus } from './SendStatus';
import { loadPrinter, printOnNetwork } from './network';
import type { Label, LabelSize } from './types';
import { UsbError, sendToUsb } from './usb';
import { useSend } from './useSend';
import { useUsbPrinter } from './useUsbPrinter';

/** ZPL file and clipboard, for whoever sends it by other means. */
function ZplTools({ labels, size }: { labels: Label[] | null; size: LabelSize }) {
  const { t } = useI18n();
  const zpl = labels?.map((l) => l.zpl).join('') ?? '';
  const download = () => {
    const url = URL.createObjectURL(new Blob([zpl], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download =
      labels?.length === 1 ? `${labels[0]!.orderLabel}-${size}.zpl` : `labels-${size}.zpl`;
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      <Button disabled={!labels} onClick={download}>
        <Download size={16} />
        {t('label.download')}
      </Button>
      {labels && <CopyButton value={zpl} label={t('label.copy')} />}
    </div>
  );
}

/** USB first, then the printer installed on the system; the network address stays in Advanced. */
export function ZebraPanel({ labels, size }: { labels: Label[] | null; size: LabelSize }) {
  const { t, locale, errorText } = useI18n();
  const usb = useUsbPrinter();
  const [network, setNetwork] = useState(loadPrinter);
  const [advanced, setAdvanced] = useState(false);
  const [target, setTarget] = useState<'usb' | 'network'>('usb');
  const job = useSend((error) =>
    error instanceof UsbError ? t(`label.usb.${error.problem}`) : errorText(error),
  );
  const sending = job.state === 'sending';

  const onUsb = () => {
    setTarget('usb');
    void job.send(() => sendToUsb(usb.device!, labels!.map((l) => l.zpl).join('')));
  };
  const onNetwork = () => {
    setTarget('network');
    // Exactly what is previewed: the same loads, already cut to the batch limit.
    const orderIds = labels!.map((l) => l.orderId);
    void job.send(() => printOnNetwork(network!, { orderIds }, size, locale));
  };
  const find = () => {
    job.reset();
    usb.find().catch((error: unknown) => void job.send(() => Promise.reject(error)));
  };
  const printText = (kind: 'usb' | 'network', idle: string) => {
    if (target !== kind) return idle;
    if (sending) return t('label.sending');
    return job.state === 'failed' ? t('common.retry') : idle;
  };

  return (
    <div className="flex flex-col gap-2" data-testid="zebra-panel">
      {usb.device && (
        <>
          <p className="text-xs text-soft">
            {t('label.connected')}{' '}
            <span className="font-semibold text-ink" data-testid="usb-printer">
              {usb.device.productName || 'Zebra'}
            </span>
          </p>
          <Button variant="primary" disabled={!labels || sending} onClick={onUsb}>
            <Printer size={16} />
            {printText('usb', t('label.printZebra'))}
          </Button>
        </>
      )}
      {network && (
        <Button
          variant={usb.device ? 'outline' : 'primary'}
          disabled={!labels || sending}
          onClick={onNetwork}
        >
          <Printer size={16} />
          {printText(
            'network',
            t('label.printOn', { name: network.model ?? `${network.host}:${network.port}` }),
          )}
        </Button>
      )}
      {usb.supported ? (
        <Button
          variant={usb.device ? 'quiet' : network ? 'outline' : 'primary'}
          disabled={sending}
          onClick={find}
        >
          <Search size={16} />
          {usb.device ? t('label.findOther') : t('label.find')}
        </Button>
      ) : (
        <p className="text-xs text-soft">{t('label.noUsb')}</p>
      )}
      <SendStatus state={job.state} problem={job.problem} />
      <Button disabled={!labels} onClick={() => window.print()}>
        <Printer size={16} />
        {t('label.systemPrinter')}
      </Button>
      <p className="text-xs text-soft">{t('label.systemHint')}</p>
      <details
        className="border-t border-line pt-2"
        data-testid="label-advanced"
        onToggle={(e) => setAdvanced(e.currentTarget.open)}
      >
        <summary className="flex min-h-10 cursor-pointer items-center justify-between text-[13px] font-semibold">
          {t('label.advanced')}
          <StateIcon icon={advanced ? ChevronUp : ChevronDown} />
        </summary>
        <div className="flex flex-col gap-3 pt-1">
          <NetworkPrinter
            saved={network}
            onSaved={(printer) => {
              job.reset();
              setNetwork(printer);
            }}
          />
          <ZplTools labels={labels} size={size} />
        </div>
      </details>
    </div>
  );
}
