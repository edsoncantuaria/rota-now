/* A Zebra plugged into this computer, reached from the browser over WebUSB (Chrome and Edge). */

export const ZEBRA_VENDOR_ID = 0x0a5f;
const PRINTER_CLASS = 7;

interface UsbEndpoint {
  endpointNumber: number;
  direction: 'in' | 'out';
  type: 'bulk' | 'interrupt' | 'isochronous';
}
interface UsbAlternate {
  alternateSetting: number;
  interfaceClass: number;
  endpoints: UsbEndpoint[];
}
interface UsbInterface {
  interfaceNumber: number;
  alternates: UsbAlternate[];
}
export interface UsbDevice {
  vendorId: number;
  productName?: string | null;
  configuration: { interfaces: UsbInterface[] } | null;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(value: number): Promise<void>;
  claimInterface(number: number): Promise<void>;
  releaseInterface(number: number): Promise<void>;
  selectAlternateInterface(number: number, alternate: number): Promise<void>;
  transferOut(endpoint: number, data: Uint8Array<ArrayBuffer>): Promise<{ status: string }>;
}
export interface Usb {
  getDevices(): Promise<UsbDevice[]>;
  requestDevice(options: { filters: { vendorId: number }[] }): Promise<UsbDevice>;
  addEventListener(type: 'connect' | 'disconnect', listener: () => void): void;
  removeEventListener(type: 'connect' | 'disconnect', listener: () => void): void;
}

/** `busy`: the system driver holds the port. `gone`: unplugged. */
export type UsbProblem = 'busy' | 'gone' | 'failed';

export class UsbError extends Error {
  constructor(readonly problem: UsbProblem) {
    super(problem);
  }
}

export const browserUsb = (): Usb | null =>
  (typeof navigator === 'undefined' ? null : (navigator as { usb?: Usb }).usb) ?? null;

/** The printer this site was already allowed to use, without asking again. */
export async function knownPrinter(usb: Usb): Promise<UsbDevice | null> {
  const devices = await usb.getDevices();
  return devices.find((d) => d.vendorId === ZEBRA_VENDOR_ID) ?? null;
}

/** Opens the browser's own device chooser; null when the person closes it. */
export async function requestPrinter(usb: Usb): Promise<UsbDevice | null> {
  try {
    return await usb.requestDevice({ filters: [{ vendorId: ZEBRA_VENDOR_ID }] });
  } catch (error) {
    if ((error as { name?: string }).name === 'NotFoundError') return null;
    throw new UsbError('failed');
  }
}

export interface OutPort {
  interfaceNumber: number;
  alternate: number;
  endpoint: number;
}

/** The printer-class interface when there is one, otherwise the first that accepts bulk data. */
export function outPort(device: UsbDevice): OutPort | null {
  const ports = (device.configuration?.interfaces ?? []).flatMap((iface) =>
    iface.alternates.flatMap((alternate) => {
      const out = alternate.endpoints.find((e) => e.direction === 'out' && e.type === 'bulk');
      return out
        ? [
            {
              interfaceNumber: iface.interfaceNumber,
              alternate: alternate.alternateSetting,
              endpoint: out.endpointNumber,
              printer: alternate.interfaceClass === PRINTER_CLASS,
            },
          ]
        : [];
    }),
  );
  const port = ports.find((p) => p.printer) ?? ports[0];
  if (!port) return null;
  const { interfaceNumber, alternate, endpoint } = port;
  return { interfaceNumber, alternate, endpoint };
}

const problemOf = (error: unknown, fallback: UsbProblem): UsbError => {
  if (error instanceof UsbError) return error;
  const name = (error as { name?: string }).name;
  return new UsbError(name === 'NotFoundError' ? 'gone' : fallback);
};

async function claim(device: UsbDevice): Promise<OutPort> {
  try {
    await device.open();
    if (!device.configuration) await device.selectConfiguration(1);
    const port = outPort(device);
    if (!port) throw new UsbError('failed');
    await device.claimInterface(port.interfaceNumber);
    if (port.alternate) await device.selectAlternateInterface(port.interfaceNumber, port.alternate);
    return port;
  } catch (error) {
    // Refused access here means another driver owns the printer.
    throw problemOf(error, 'busy');
  }
}

export async function sendToUsb(device: UsbDevice, zpl: string): Promise<void> {
  try {
    const port = await claim(device);
    try {
      const result = await device.transferOut(port.endpoint, new TextEncoder().encode(zpl));
      if (result.status !== 'ok') throw new UsbError('failed');
    } catch (error) {
      throw problemOf(error, 'failed');
    } finally {
      await device.releaseInterface(port.interfaceNumber).catch(() => undefined);
    }
  } finally {
    await device.close().catch(() => undefined);
  }
}
