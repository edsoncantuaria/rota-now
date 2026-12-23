import { expect, test, type Page } from '@playwright/test';
import { createServer, type Server } from 'node:net';
import { expectAccessible, newBusiness, newOrder, openBoard, watch } from './helpers';

/** Set to a folder to save pictures of the print flows. */
const PRINTS = process.env.LABEL_PRINTS_DIR;
const PRINTER_PORT = 9105;
const jobs: string[] = [];
let printer: Server;

test.beforeAll(async () => {
  printer = createServer((socket) => {
    let data = '';
    socket.on('error', () => undefined);
    socket.on('data', (chunk) => {
      data += chunk.toString('utf8');
      if (data.startsWith('~HI')) socket.write('\u0002ZD421,V84.20.1Z,8,8176KB\u0003\r\n');
    });
    socket.on('end', () => jobs.push(data));
  });
  await new Promise<void>((resolve) => printer.listen(PRINTER_PORT, '127.0.0.1', resolve));
});
test.afterAll(() => void printer.close());

/** A WebUSB double: the chooser and the transfer, which no headless browser has. */
async function fakeUsb(page: Page, behaviour: 'ok' | 'cancel' | 'busy'): Promise<void> {
  await page.addInitScript((mode) => {
    const fail = (name: string) => Promise.reject(Object.assign(new Error(name), { name }));
    const sent: number[] = [];
    let allowed = false;
    const device = {
      vendorId: 0x0a5f,
      productName: 'ZD220',
      configuration: {
        interfaces: [
          {
            interfaceNumber: 0,
            alternates: [
              {
                alternateSetting: 0,
                interfaceClass: 7,
                endpoints: [{ endpointNumber: 1, direction: 'out', type: 'bulk' }],
              },
            ],
          },
        ],
      },
      open: async () => undefined,
      close: async () => undefined,
      claimInterface: () => (mode === 'busy' ? fail('NetworkError') : Promise.resolve()),
      releaseInterface: async () => undefined,
      transferOut: async (_: number, data: Uint8Array) => {
        sent.push(data.length);
        return { status: 'ok' };
      },
    };
    Object.defineProperty(navigator, 'usb', {
      value: {
        getDevices: async () => (allowed ? [device] : []),
        requestDevice: async () => {
          if (mode === 'cancel') return fail('NotFoundError');
          allowed = true;
          return device;
        },
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      },
    });
    Object.assign(window, { usbSent: sent });
  }, behaviour);
}

async function openLabels(page: Page, loads = 1) {
  await newBusiness(page);
  for (let i = 0; i < loads; i += 1) await newOrder(page, `Print Person ${i + 1}`);
  await openBoard(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'Print labels' }).click();
  const modal = page.getByRole('dialog', { name: 'Shipping label' });
  await expect(modal.getByTestId('label-barcode').first()).toBeVisible();
  return modal;
}

async function picture(page: Page, name: string): Promise<void> {
  if (!PRINTS) return;
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.waitForTimeout(400);
  await page.getByRole('dialog').screenshot({ path: `${PRINTS}/${name}.png` });
}

test('offers Zebra or A4 up front, with the address tucked into Advanced', async ({ page }) => {
  await fakeUsb(page, 'ok');
  const clean = watch(page);
  const modal = await openLabels(page);
  const mode = modal.getByRole('group', { name: 'Where to print' });
  await expect(mode.getByRole('button', { name: 'Zebra' })).toHaveAttribute('aria-pressed', 'true');
  await expect(mode.getByRole('button', { name: 'A4 to cut out' })).toBeVisible();
  await expect(modal.getByRole('button', { name: 'System printer' })).toBeVisible();
  await expect(modal.getByLabel('Printer IP')).toBeHidden();
  await expect(modal).not.toContainText(/script|bridge|\.mjs/i);
  await picture(page, '1-zebra');
  await expectAccessible(page);
  clean();
});

test('finds the USB Zebra once and prints with one press', async ({ page }) => {
  await fakeUsb(page, 'ok');
  const modal = await openLabels(page);
  await modal.getByRole('button', { name: 'Find a Zebra on this computer' }).click();
  await expect(modal.getByTestId('usb-printer')).toHaveText('ZD220');
  await modal.getByRole('button', { name: 'Print on the Zebra' }).click();
  await expect(modal.getByTestId('print-status')).toHaveText('Sent to the printer.');
  expect(
    await page.evaluate(() => (window as unknown as { usbSent: number[] }).usbSent.length),
  ).toBe(1);
  await picture(page, '1b-zebra-connected');
});

test('says nothing when the chooser is closed', async ({ page }) => {
  await fakeUsb(page, 'cancel');
  const modal = await openLabels(page);
  await modal.getByRole('button', { name: 'Find a Zebra on this computer' }).click();
  await expect(modal.getByTestId('usb-printer')).toHaveCount(0);
  await expect(modal.getByRole('alert')).toHaveCount(0);
});

test('explains a port held by another driver and offers to try again', async ({ page }) => {
  await fakeUsb(page, 'busy');
  const modal = await openLabels(page);
  await modal.getByRole('button', { name: 'Find a Zebra on this computer' }).click();
  await modal.getByRole('button', { name: 'Print on the Zebra' }).click();
  await expect(modal.getByTestId('print-status')).toContainText('Another driver is using');
  await expect(modal.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('shows a way out instead of a dead button without WebUSB', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'usb', { value: undefined }));
  const modal = await openLabels(page);
  await expect(modal.getByText('This browser cannot reach USB printers.')).toBeVisible();
  await expect(modal.getByRole('button', { name: /Find a Zebra/ })).toHaveCount(0);
  await expect(modal.getByRole('button', { name: 'System printer' })).toBeEnabled();
});

test('tests a network printer, remembers it and prints on it', async ({ page }) => {
  const modal = await openLabels(page);
  await modal.getByText('Advanced', { exact: true }).click();
  const result = modal.getByTestId('printer-test-result');

  await modal.getByLabel('Printer IP').fill('192.168.0.50');
  await modal.getByRole('button', { name: 'Test connection' }).click();
  await expect(result).toContainText('cannot reach an address of your local network');

  await modal.getByLabel('Printer IP').fill('169.254.169.254');
  await modal.getByRole('button', { name: 'Test connection' }).click();
  await expect(result).toContainText('Type a printer IP');

  await modal.getByLabel('Printer IP').fill('127.0.0.1');
  await modal.getByLabel('Port').fill(String(PRINTER_PORT));
  await modal.getByRole('button', { name: 'Test connection' }).click();
  await expect(result).toHaveText('Connected to ZD421. Saved on this device.');
  await picture(page, '2-advanced');

  const before = jobs.length;
  await modal.getByRole('button', { name: 'Print on ZD421' }).click();
  await expect(modal.getByTestId('print-status')).toHaveText('Sent to the printer.');
  await expect.poll(() => jobs.slice(before).join('')).toContain('^XA');

  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'Print labels' }).click();
  await expect(modal.getByRole('button', { name: 'Print on ZD421' })).toBeVisible();
});

test('lays several labels out on A4 and prints only the sheets', async ({ page }) => {
  const modal = await openLabels(page, 5);
  await modal.getByRole('button', { name: 'A4 to cut out' }).click();
  await expect(modal.getByTestId('a4-summary')).toHaveText('4 per sheet · 5 labels · sheets: 2.');
  await expect(modal.getByRole('img', { name: 'A4 sheet 1' })).toBeVisible();
  await expect(modal.getByRole('button', { name: 'Print on A4' })).toBeVisible();
  await expect(page.locator('.print-sheet')).toHaveCount(2);
  await picture(page, '3-a4-preview');
  await expectAccessible(page);

  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.print-sheet').first()).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();
  const sheet = await page.locator('.print-sheet').first().boundingBox();
  // 210 mm at 96 CSS pixels per inch.
  expect(sheet!.width).toBeCloseTo(793.7, 0);
  if (PRINTS) {
    await page.setViewportSize({ width: 794, height: 1123 });
    await page
      .locator('.print-sheet')
      .first()
      .screenshot({ path: `${PRINTS}/4-a4-sheet.png` });
    await page.pdf({ path: `${PRINTS}/4-a4-sheets.pdf`, preferCSSPageSize: true });
  }
  await page.emulateMedia({ media: 'screen' });

  await modal.getByRole('button', { name: '100 × 50 mm' }).click();
  await expect(modal.getByTestId('a4-summary')).toHaveText('10 per sheet · 5 labels · sheets: 1.');
  if (PRINTS) {
    await page.emulateMedia({ media: 'print' });
    await page.setViewportSize({ width: 794, height: 1123 });
    await page.locator('.print-sheet').screenshot({ path: `${PRINTS}/4b-a4-sheet-100x50.png` });
  }
});

test('centres a single label on its own sheet', async ({ page }) => {
  const modal = await openLabels(page);
  await modal.getByRole('button', { name: 'A4 to cut out' }).click();
  await expect(modal.getByTestId('a4-summary')).toContainText('One label, real size');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.print-sheet [data-testid="sheet-label"]')).toHaveCount(1);
  if (PRINTS) {
    await page.setViewportSize({ width: 794, height: 1123 });
    await page.locator('.print-sheet').screenshot({ path: `${PRINTS}/5-a4-single.png` });
  }
});
