import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { expectAccessible, newBusiness, newOrder, openBoard, signIn } from './helpers';

test.beforeEach(async ({ page }) => {
  await newBusiness(page);
});

async function openMenu(page: import('@playwright/test').Page, item: string) {
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

test('imports a CSV file, reporting bad rows before creating anything', async ({ page }) => {
  await openBoard(page);
  await openMenu(page, 'Import loads');
  const modal = page.getByRole('dialog', { name: 'Import loads' });
  const { stores } = (await (await page.request.get('/api/stores')).json()) as {
    stores: { name: string }[];
  };
  const template = await modal
    .getByRole('link', { name: 'Download template' })
    .getAttribute('href');
  const header = decodeURIComponent(template!.split(',').slice(1).join(','))
    .replace('\uFEFF', '')
    .split('\n')[0]!;
  const row = (values: Record<string, string>) =>
    header
      .split(',')
      .map((column) => values[column.trim()] ?? '')
      .join(',');
  const good = {
    customer: 'Imported Person',
    phone: '21988887777',
    address: '"Rua do Catete, 310"',
    pickup: stores[0]!.name,
  };
  const csv = [header, row(good), row({ ...good, customer: 'X', phone: '12' })].join('\n');
  await modal
    .locator('input[type="file"]')
    .setInputFiles({ name: 'orders.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await modal.getByRole('button', { name: 'Check file' }).click();
  await expect(modal.getByText('1 of 2 rows are ready.')).toBeVisible();
  await expect(modal.getByTestId('import-report')).toContainText('3');
  await expect(modal.getByTestId('import-report')).toContainText('Invalid phone');
  await expectAccessible(page);
  await modal.getByRole('button', { name: 'Import 1 loads' }).click();
  await expect(modal.getByText('1 loads imported.')).toBeVisible();
});

test('exports orders as CSV and the whole account as JSON', async ({ page }) => {
  await newOrder(page, 'Export Me');
  await openBoard(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  const csv = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Export CSV' }).click();
  expect((await (await csv).createReadStream()).read).toBeTruthy();
  const file = await (await page.request.get('/api/orders/export?format=csv')).text();
  expect(file).toContain('Export Me');
  await page.keyboard.press('Escape');
  await openMenu(page, 'Settings');
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Export all data' }).click();
  expect((await download).suggestedFilename()).toBe('rotanow-export.json');
});

test('a viewer sees everything and can change nothing', async ({ page }) => {
  await newOrder(page, 'Read Only');
  const viewer = {
    email: `viewer-${randomBytes(4).toString('hex')}@example.com`,
    password: 'viewer-password-1',
  };
  const created = await page.request.post('/api/team', {
    data: { name: 'Vera Viewer', role: 'viewer', ...viewer },
  });
  expect(created.status()).toBe(201);
  await page.context().clearCookies();
  await signIn(page, viewer);
  await openBoard(page);
  await expect(page.getByText('Read-only')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New load' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Optimize routes' })).toHaveCount(0);
  if (!(await page.getByTestId('queue').isVisible())) await page.getByTestId('show-queue').click();
  await page.getByTestId('queue-order').first().click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Assign driver' })).toHaveCount(
    0,
  );
});

test('stores, team, history and settings panels work', async ({ page }) => {
  await openBoard(page);
  await openMenu(page, 'Depots & pickup points');
  const stores = page.getByRole('dialog', { name: 'Depots & pickup points' });
  await stores.getByLabel('Name').fill('Dock Nine');
  await stores.getByRole('textbox', { name: 'Address' }).fill('Botafogo');
  await stores.getByRole('textbox', { name: 'Address' }).press('Enter');
  await stores.getByRole('button', { name: /Praia de Botafogo/ }).click();
  await stores.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(stores.getByText('Dock Nine')).toBeVisible();
  await expectAccessible(page);
  await openMenu(page, 'Team');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'History', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Delivery history' })).toContainText(
    'No delivery in this period.',
  );
  await openMenu(page, 'Settings');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Delete account' }).click();
  await page
    .getByRole('alertdialog', { name: 'Delete the account?' })
    .getByLabel('Password', { exact: true })
    .fill('e2e-password-123');
  await page
    .getByRole('alertdialog', { name: 'Delete the account?' })
    .getByRole('button', { name: 'Delete account' })
    .click();
  await page.waitForURL((url) => !url.pathname.startsWith('/app'));
});
