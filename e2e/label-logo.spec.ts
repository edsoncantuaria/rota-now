import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expectAccessible, newBusiness, newOrder, openBoard, watch } from './helpers';

const LOGO = fileURLToPath(new URL('./fixtures/logo-transportadora.png', import.meta.url));
/** Set to a folder to save pictures of the modal with the logo. */
const PRINTS = process.env.LABEL_PRINTS_DIR;

async function openLabel(page: Page): Promise<Locator> {
  await openBoard(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'Print labels' }).click();
  return page.getByRole('dialog', { name: 'Shipping label' });
}

async function downloadZpl(page: Page, modal: Locator): Promise<string> {
  const advanced = modal.getByTestId('label-advanced');
  if ((await advanced.getAttribute('open')) === null) await advanced.locator('summary').click();
  const download = page.waitForEvent('download');
  await modal.getByRole('button', { name: 'Download ZPL' }).click();
  return readFile((await (await download).path())!, 'utf8');
}

/** The whole modal, once the confirmation toast is gone. */
async function picture(page: Page, modal: Locator, name: string): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await expect(page.getByText('Label branding saved.')).toHaveCount(0);
  await modal.screenshot({ path: `${PRINTS}/${name}.png` });
}

test.beforeEach(async ({ page }) => {
  await newBusiness(page);
  await newOrder(page, 'Logo Person');
});

test('uploads a company logo, previews both sizes, toggles and removes it', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const clean = watch(page);
  const modal = await openLabel(page);
  const preview = modal.getByRole('img', { name: /^RN1-/ });
  const logo = preview.getByTestId('label-logo');
  await expect(preview).toBeVisible();
  await expect(logo).toHaveCount(0);
  const standard = await downloadZpl(page, modal);
  expect(standard).not.toContain('^GFA');

  await modal.getByTestId('logo-file').setInputFiles(LOGO);
  await expect(logo).toBeVisible();
  const large = await downloadZpl(page, modal);
  expect(large).toMatch(/\^FO40,\d+\^GFA,\d+,\d+,23,[0-9A-F]+\^FS/);
  // Transparent artwork must stay paper: a mostly black block would be a flattening mistake.
  const hex = /\^GFA,\d+,\d+,\d+,([0-9A-F]+)/.exec(large)![1]!;
  const ink = [...hex].reduce((n, c) => n + parseInt(c, 16).toString(2).split('1').length - 1, 0);
  expect(ink / (hex.length * 4)).toBeGreaterThan(0.1);
  expect(ink / (hex.length * 4)).toBeLessThan(0.7);

  if (PRINTS) await picture(page, modal, 'zebra-label-logo');
  await modal.getByRole('button', { name: 'Copy ZPL' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(large);
  await expect(page.locator('.print-label [data-testid="label-logo"]')).toHaveCount(1);
  await expectAccessible(page);

  await modal.getByRole('button', { name: '100 × 50 mm' }).click();
  await expect(preview).toHaveAttribute('viewBox', '0 0 799 400');
  await expect(logo).toBeVisible();
  expect(await downloadZpl(page, modal)).toMatch(/\^FO610,\d+\^GFA,\d+,\d+,\d+,[0-9A-F]+\^FS/);
  if (PRINTS) await picture(page, modal, 'zebra-label-logo-100x50');

  await modal.getByRole('textbox', { name: 'Name on the label' }).fill('Serra Azul Cargas');
  await modal.getByRole('button', { name: 'Save name' }).click();
  await expect(preview).toContainText('Serra Azul');

  const include = modal.getByRole('switch', { name: 'Include logo on the label' });
  await include.click();
  await expect(include).toHaveAttribute('aria-checked', 'false');
  await expect(preview).toBeVisible();
  await expect(logo).toHaveCount(0);
  expect(await downloadZpl(page, modal)).not.toContain('^GFA');
  await include.click();
  await expect(logo).toBeVisible();

  await modal.getByRole('button', { name: 'Remove logo' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove logo' }).click();
  await expect(modal.getByText('No logo on the labels yet.')).toBeVisible();
  await expect(preview).toBeVisible();
  await expect(logo).toHaveCount(0);
  await modal.getByRole('button', { name: '100 × 150 mm' }).click();
  await expect(preview).toHaveAttribute('viewBox', '0 0 799 1199');
  expect(await downloadZpl(page, modal)).toBe(standard);
  clean();
});

test('accepts SVG and explains files that cannot be a logo', async ({ page }) => {
  const modal = await openLabel(page);
  const input = modal.getByTestId('logo-file');
  const svg = (fill: string) =>
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60"><rect width="90" height="60" fill="${fill}"/></svg>`,
    );
  await input.setInputFiles({
    name: 'a.gif',
    mimeType: 'image/gif',
    buffer: Buffer.from('GIF89a'),
  });
  await expect(modal.getByRole('alert')).toHaveText('Choose a PNG, JPG, SVG or WebP image.');
  await input.setInputFiles({
    name: 'big.png',
    mimeType: 'image/png',
    buffer: Buffer.alloc(2 * 1024 * 1024 + 1),
  });
  await expect(modal.getByRole('alert')).toHaveText('The image is larger than 2 MB.');
  await input.setInputFiles({ name: 'w.svg', mimeType: 'image/svg+xml', buffer: svg('#ffffff') });
  await expect(modal.getByRole('alert')).toContainText('comes out blank');
  await input.setInputFiles({ name: 'k.svg', mimeType: 'image/svg+xml', buffer: svg('#000000') });
  await expect(modal.getByTestId('label-logo').first()).toBeAttached();
  await expect(modal.getByRole('alert')).toHaveCount(0);
});
