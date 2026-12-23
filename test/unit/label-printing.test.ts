import { afterEach, describe, expect, it, vi } from 'vitest';
import { hostKind, isPrinterPort } from '../../src/domain/printer-address';
import { zebraModel } from '../../src/services/printer';
import { loadPrinter, parsePrinter, savePrinter } from '../../web/src/labels/network';
import { PAGE, cropMarks, perSheet, sheetBoxes, type Box } from '../../web/src/labels/sheet';
import {
  UsbError,
  ZEBRA_VENDOR_ID,
  browserUsb,
  knownPrinter,
  outPort,
  requestPrinter,
  sendToUsb,
  type Usb,
  type UsbDevice,
} from '../../web/src/labels/usb';

const named = (name: string) => Object.assign(new Error(name), { name });

function fakeDevice(over: Partial<UsbDevice> = {}) {
  const sent: { endpoint: number; text: string }[] = [];
  const calls: string[] = [];
  const endpoints = (n: number) => [
    { endpointNumber: n + 1, direction: 'in' as const, type: 'bulk' as const },
    { endpointNumber: n, direction: 'out' as const, type: 'bulk' as const },
  ];
  const device: UsbDevice = {
    vendorId: ZEBRA_VENDOR_ID,
    productName: 'ZD220',
    configuration: {
      interfaces: [
        {
          interfaceNumber: 0,
          alternates: [{ alternateSetting: 0, interfaceClass: 255, endpoints: endpoints(5) }],
        },
        {
          interfaceNumber: 1,
          alternates: [{ alternateSetting: 0, interfaceClass: 7, endpoints: endpoints(1) }],
        },
      ],
    },
    open: async () => void calls.push('open'),
    close: async () => void calls.push('close'),
    selectConfiguration: async () => void calls.push('configure'),
    claimInterface: async (n) => void calls.push(`claim ${n}`),
    releaseInterface: async (n) => void calls.push(`release ${n}`),
    selectAlternateInterface: async () => void calls.push('alternate'),
    transferOut: async (endpoint, data) => {
      sent.push({ endpoint, text: new TextDecoder().decode(data) });
      return { status: 'ok' };
    },
    ...over,
  };
  return { device, sent, calls };
}

const fakeUsb = (over: Partial<Usb>): Usb => ({
  getDevices: async () => [],
  requestDevice: async () => fakeDevice().device,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  ...over,
});

const problem = (job: Promise<unknown>) =>
  job.then(
    () => 'none',
    (error: unknown) => (error as UsbError).problem,
  );

describe('USB Zebra', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is supported only where the browser has WebUSB', () => {
    vi.stubGlobal('navigator', {});
    expect(browserUsb()).toBeNull();
    const usb = fakeUsb({});
    vi.stubGlobal('navigator', { usb });
    expect(browserUsb()).toBe(usb);
  });

  it('reuses the allowed printer and ignores other vendors', async () => {
    const zebra = fakeDevice().device;
    const other = fakeDevice({ vendorId: 0x1234 }).device;
    expect(await knownPrinter(fakeUsb({ getDevices: async () => [other, zebra] }))).toBe(zebra);
    expect(await knownPrinter(fakeUsb({ getDevices: async () => [other] }))).toBeNull();
  });

  it('asks only for Zebra devices and treats a closed chooser as no choice', async () => {
    const requestDevice = vi.fn(async () => Promise.reject(named('NotFoundError')));
    expect(await requestPrinter(fakeUsb({ requestDevice }))).toBeNull();
    expect(requestDevice).toHaveBeenCalledWith({ filters: [{ vendorId: ZEBRA_VENDOR_ID }] });
    const refused = fakeUsb({ requestDevice: async () => Promise.reject(named('SecurityError')) });
    expect(await problem(requestPrinter(refused))).toBe('failed');
  });

  it('sends the bytes to the bulk endpoint of the printer-class interface', async () => {
    const { device, sent, calls } = fakeDevice();
    await sendToUsb(device, '^XA^XZ');
    expect(sent).toEqual([{ endpoint: 1, text: '^XA^XZ' }]);
    expect(calls).toEqual(['open', 'claim 1', 'release 1', 'close']);
  });

  it('falls back to the first interface that takes bulk data', () => {
    const { device } = fakeDevice();
    device.configuration!.interfaces.pop();
    expect(outPort(device)).toEqual({ interfaceNumber: 0, alternate: 0, endpoint: 5 });
  });

  it('tells a busy driver, an unplugged printer and a refused job apart', async () => {
    const busy = fakeDevice({
      claimInterface: async () => Promise.reject(named('NetworkError')),
    });
    expect(await problem(sendToUsb(busy.device, 'x'))).toBe('busy');
    expect(busy.calls).toContain('close');
    const denied = fakeDevice({ open: async () => Promise.reject(named('SecurityError')) });
    expect(await problem(sendToUsb(denied.device, 'x'))).toBe('busy');
    const gone = fakeDevice({ transferOut: async () => Promise.reject(named('NotFoundError')) });
    expect(await problem(sendToUsb(gone.device, 'x'))).toBe('gone');
    const stalled = fakeDevice({ transferOut: async () => ({ status: 'stall' }) });
    expect(await problem(sendToUsb(stalled.device, 'x'))).toBe('failed');
  });
});

describe('network printer address', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['192.168.0.50', 'private'],
    ['10.1.2.3', 'private'],
    ['172.31.0.1', 'private'],
    ['100.100.100.200', 'private'],
    ['8.8.8.8', 'public'],
    ['172.32.0.1', 'public'],
    ['127.0.0.1', 'loopback'],
    ['0.0.0.0', 'blocked'],
    ['169.254.169.254', 'blocked'],
    ['168.63.129.16', 'blocked'],
    ['224.0.0.1', 'blocked'],
    ['255.255.255.255', 'blocked'],
    ['localhost', 'blocked'],
    ['printer.local', 'blocked'],
    ['0x7f.0.0.1', 'blocked'],
    ['010.0.0.1', 'blocked'],
    ['2130706433', 'blocked'],
    ['::1', 'blocked'],
  ])('%s is %s', (host, kind) => expect(hostKind(host)).toBe(kind));

  it('accepts printer ports only', () => {
    expect([9100, 9109].every(isPrinterPort)).toBe(true);
    expect([22, 80, 9099, 9110, 9100.5].some(isPrinterPort)).toBe(false);
    expect(parsePrinter(' 192.168.0.9 ', '')).toEqual({ host: '192.168.0.9', port: 9100 });
    expect(parsePrinter('192.168.0.9', '22')).toBeNull();
    expect(parsePrinter('169.254.169.254', '9100')).toBeNull();
  });

  it('saves and reloads the printer of this device, dropping a tampered one', () => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    });
    expect(loadPrinter()).toBeNull();
    savePrinter({ host: '192.168.0.9', port: 9100, model: 'ZD421' });
    expect(loadPrinter()).toEqual({ host: '192.168.0.9', port: 9100, model: 'ZD421' });
    data.set('rotanow.netprinter', '{"host":"169.254.169.254","port":9100}');
    expect(loadPrinter()).toBeNull();
    data.set('rotanow.netprinter', 'not json');
    expect(loadPrinter()).toBeNull();
  });

  it('reads the model only from a Zebra identification', () => {
    expect(zebraModel('\u0002ZD421-203dpi ZPL,V84.20.1Z,8,8176KB\u0003\r\n')).toBe(
      'ZD421-203dpi ZPL',
    );
    expect(zebraModel('HTTP/1.1 400 Bad Request')).toBeNull();
    expect(zebraModel('SSH-2.0-OpenSSH_9.6')).toBeNull();
    expect(zebraModel('')).toBeNull();
  });
});

describe('A4 sheets', () => {
  const inside = (b: Box) =>
    b.x >= 8 - 1e-9 && b.y >= 8 - 1e-9 && b.x + b.width <= 202.001 && b.y + b.height <= 289.001;
  const overlap = (a: Box, b: Box) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

  it.each([
    ['100x150', 4],
    ['100x50', 10],
  ] as const)('fits %s labels %i to a sheet without overlap', (size, count) => {
    expect(perSheet(size)).toBe(count);
    const sheets = sheetBoxes(size, count + 1);
    expect(sheets.map((s) => s.length)).toEqual([count, 1]);
    for (const [i, box] of sheets[0]!.entries()) {
      expect(inside(box)).toBe(true);
      expect(box.width / box.height).toBeCloseTo(size === '100x150' ? 100 / 150 : 2);
      // Never shrunk below what a scanner still reads.
      expect(box.width).toBeGreaterThan(90);
      expect(sheets[0]!.slice(i + 1).some((other) => overlap(box, other))).toBe(false);
    }
  });

  it.each([
    ['100x150', 100, 150],
    ['100x50', 100, 50],
  ] as const)('centres a single %s label at its real size', (size, width, height) => {
    expect(sheetBoxes(size, 1)).toEqual([
      [{ x: (PAGE.width - width) / 2, y: (PAGE.height - height) / 2, width, height }],
    ]);
  });

  it('keeps the crop marks outside the label and on the paper', () => {
    const box = sheetBoxes('100x150', 4)[0]![0]!;
    const marks = cropMarks(box);
    expect(marks).toHaveLength(8);
    for (const { x1, y1, x2, y2 } of marks) {
      expect(Math.min(x1, x2, y1, y2)).toBeGreaterThan(0);
      const within = (x: number, y: number) =>
        x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height;
      expect(within(x1, y1) || within(x2, y2)).toBe(false);
    }
  });
});
