/* The network printer saved on this device, and the calls that reach it through the server. */
import {
  PRINTER_PORT,
  hostKind,
  isPrinterPort,
  type PrinterAddress,
} from '../../../src/domain/printer-address';
import { api } from '../lib/api';
import { readStored, store } from '../lib/prefs';
import type { LabelSelection, LabelSize } from './types';

export { PRINTER_PORT };

export interface SavedPrinter extends PrinterAddress {
  /** Model the printer announced when it was tested; null when it did not. */
  model: string | null;
}

const KEY = 'rotanow.netprinter';

/** The address typed, or null when it cannot be a printer. */
export function parsePrinter(host: string, port: string): PrinterAddress | null {
  const address = { host: host.trim(), port: port.trim() ? Number(port.trim()) : PRINTER_PORT };
  return hostKind(address.host) !== 'blocked' && isPrinterPort(address.port) ? address : null;
}

export function loadPrinter(): SavedPrinter | null {
  try {
    const saved = JSON.parse(readStored(KEY) ?? 'null') as Partial<SavedPrinter> | null;
    const address = saved && parsePrinter(String(saved.host ?? ''), String(saved.port ?? ''));
    return address ? { ...address, model: saved?.model ?? null } : null;
  } catch {
    return null;
  }
}

export const savePrinter = (printer: SavedPrinter): void => store(KEY, JSON.stringify(printer));

export const testPrinter = async ({ host, port }: PrinterAddress): Promise<SavedPrinter> => {
  const res = await api<{ model: string | null }>('/api/labels/test-printer', {
    body: { host, port },
  });
  return { host, port, model: res.model };
};

export const printOnNetwork = (
  { host, port }: PrinterAddress,
  selection: LabelSelection,
  size: LabelSize,
  lang: string,
) => api('/api/labels/print-network', { body: { ...selection, host, port, size, lang } });
