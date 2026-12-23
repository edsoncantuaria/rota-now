import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  assign,
  expectAccessible,
  newBusiness,
  newCourier,
  newOrder,
  openBoard,
  watch,
} from './helpers';

test.beforeEach(async ({ page }) => {
  await newBusiness(page);
});

test('shows speed and follows one driver until the map is moved', async ({ page }) => {
  const clean = watch(page);
  const courier = await newCourier(page);
  await assign(page, await newOrder(page), courier);
  const moved = await page.request.post('/api/courier/positions', {
    headers: courier.auth,
    data: {
      points: [
        {
          id: randomUUID(),
          lat: -22.9071,
          lng: -43.1733,
          at: Date.now(),
          speedMps: 10,
          heading: 90,
        },
      ],
    },
  });
  expect(moved.status()).toBe(200);
  await openBoard(page);
  await page.getByRole('button', { name: /^Drivers/ }).click();
  await expect(page.getByTestId('queue-speed')).toHaveText('36 km/h');
  await page.getByTestId('queue-courier').click();
  await expect(page.getByTestId('driver-speed')).toContainText('36 km/h');
  await page.getByRole('button', { name: 'Follow', exact: true }).click();

  const bar = page.getByTestId('follow-bar');
  await expect(page.getByRole('region', { name: 'Following Marta Test' })).toBeVisible();
  await expect(page.getByTestId('follow-speed')).toHaveText('36 km/h');
  await expect(page.getByTestId('map')).toHaveAttribute('data-following', 'true');
  await expectAccessible(page);

  const box = (await page.getByTestId('map').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 220, box.y + box.height / 2 + 90, { steps: 8 });
  await page.mouse.up();
  await expect(bar).toHaveAttribute('data-paused', 'true');
  await expect(page.getByTestId('map')).toHaveAttribute('data-following', 'false');
  await bar.getByRole('button', { name: 'Resume' }).click();
  await expect(bar).toHaveAttribute('data-paused', 'false');
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
  clean();
});

test('records a failed delivery, reschedules it and reports it', async ({ page }) => {
  const clean = watch(page);
  const courier = await newCourier(page);
  const order = await newOrder(page);
  await assign(page, order, courier);
  await openBoard(page);
  await page.getByTestId('queue-order').filter({ hasText: order.label }).click();
  const drawer = page.getByRole('dialog', { name: 'Helena Test' });
  await drawer.getByRole('button', { name: 'Record failed delivery' }).click();
  const fail = page.getByRole('alertdialog', { name: `Failed delivery ${order.label}` });
  await fail.getByRole('button', { name: 'Record failed delivery' }).click();
  await expect(drawer).toContainText('Recipient absent');

  await drawer.getByRole('button', { name: 'Reschedule delivery' }).click();
  const again = page.getByRole('dialog', { name: `Reschedule ${order.label}` });
  await again.getByRole('textbox', { name: 'New deadline' }).fill('soon');
  await again.getByRole('button', { name: 'Reschedule delivery' }).click();
  await expect(again).toContainText('HH:MM');
  await again.getByRole('textbox', { name: 'New deadline' }).fill('15:30');
  await again.getByRole('button', { name: 'Reschedule delivery' }).click();
  await expect(again).toHaveCount(0);
  await expect(drawer).toContainText('Delivery rescheduled');
  await drawer.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'History', exact: true }).click();
  await page.getByRole('button', { name: 'Performance' }).click();
  const report = page.getByTestId('performance');
  await expect(report.getByTestId('report.failed')).toContainText('1');
  await expect(report).toContainText('Marta Test');
  const download = page.waitForEvent('download');
  await report.getByRole('link', { name: 'Download CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.csv$/);
  await expectAccessible(page);
  clean();
});

test('adds a signed webhook, shows the secret once and removes it', async ({ page }) => {
  const clean = watch(page);
  await openBoard(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'Integrations' }).click();
  const panel = page.getByRole('dialog', { name: 'Integrations' });
  const url = panel.getByRole('textbox', { name: 'Destination address' });
  await url.fill('http://erp.example.com/hook');
  await panel.getByRole('button', { name: 'Add webhook' }).click();
  await expect(page.getByTestId('toasts')).toContainText('public https');
  await url.fill('https://erp.example.invalid/hook');
  await panel.getByRole('button', { name: 'Add webhook' }).click();
  await expect(panel.getByTestId('webhook-secret')).toContainText('whsec_');
  const endpoint = panel.getByTestId('webhook-endpoint');
  await expect(endpoint).toContainText('erp.example.invalid');
  await expectAccessible(page);
  await endpoint.getByRole('button', { name: 'Remove' }).click();
  await page
    .getByRole('alertdialog', { name: 'Remove webhook?' })
    .getByRole('button', { name: 'Remove' })
    .click();
  await expect(endpoint).toHaveCount(0);
  clean();
});
