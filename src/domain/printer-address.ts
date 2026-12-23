/*
 * Where a label may be sent over TCP. Pure, shared by the server and the web form. The rules keep
 * the print endpoints from becoming a way to reach other services: IPv4 literals only (no names to
 * resolve or rebind), printer ports only, and never the machine itself or a metadata address.
 */

export const PRINTER_PORT = 9100;
export const PRINTER_PORT_MAX = 9109;

export interface PrinterAddress {
  host: string;
  port: number;
}

/** `public` is reachable from anywhere; `private` only from inside its own network. */
export type HostKind = 'public' | 'private' | 'loopback' | 'blocked';

const OCTET = '(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const IPV4 = new RegExp(`^${OCTET}\\.${OCTET}\\.${OCTET}\\.${OCTET}$`);

export const isIPv4 = (host: string): boolean => IPV4.test(host);

export const isPrinterPort = (port: number): boolean =>
  Number.isInteger(port) && port >= PRINTER_PORT && port <= PRINTER_PORT_MAX;

export function hostKind(host: string): HostKind {
  if (!isIPv4(host)) return 'blocked';
  const [a = 0, b = 0] = host.split('.').map(Number);
  if (a === 127) return 'loopback';
  // "This network", link-local (cloud metadata lives there), multicast, reserved and Azure's host.
  if (a === 0 || (a === 169 && b === 254) || a >= 224 || host === '168.63.129.16') return 'blocked';
  if (
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 198 && (b === 18 || b === 19))
  )
    return 'private';
  return 'public';
}
