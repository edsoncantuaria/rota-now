import { expect, test } from '@playwright/test';
import { expectAccessible, newBusiness, newCourier, openBoard, watch } from './helpers';

test('the company controls who uses the app, from the dispatch board', async ({ page }) => {
  const clean = watch(page);
  await newBusiness(page);
  const active = await newCourier(page, 'Marina Duarte');

  // A second driver changes phones: the new activation waits for the company.
  const second = await newCourier(page, 'Caio Ferraz');
  const issued = await page.request.post(`/api/couriers/${second.id}/pairing`);
  const { code } = (await issued.json()) as { code: string };
  const swapped = await page.request.post('/api/courier/enroll', {
    data: {
      invite: code,
      consent: true,
      consentVersion: '1',
      deviceId: 'test-phone-2',
      deviceName: 'Galaxy A55',
    },
  });
  expect(await swapped.json()).toMatchObject({ state: 'pending' });

  await openBoard(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'Driver access' }).click();
  const panel = page.getByRole('dialog', { name: 'Driver access' });
  const row = (name: string) => panel.getByTestId('access-row').filter({ hasText: name });
  await expect(row('Caio Ferraz').getByTestId('access-state')).toHaveText('Waiting for approval');
  await expect(row('Caio Ferraz')).toContainText('Galaxy A55');
  await row('Caio Ferraz').getByRole('button', { name: 'History' }).click();
  await expect(row('Caio Ferraz')).toContainText('Activated on a new phone');
  await expectAccessible(page);
  if (process.env.PRINTS)
    // The test tile server paints flat colour, so the print leaves the map layer out.
    await page.screenshot({
      path: 'docs/prints/credentialing-dispatch.png',
      style: '.maplibregl-canvas-container { visibility: hidden }',
    });

  await row('Caio Ferraz').getByRole('button', { name: 'Approve' }).click();
  await expect(row('Caio Ferraz').getByTestId('access-state')).toHaveText('Active');

  await row('Marina Duarte').getByRole('button', { name: 'Revoke' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Revoke' }).click();
  await expect(row('Marina Duarte').getByTestId('access-state')).toHaveText('Revoked');
  const refused = await page.request.get('/api/courier/me', { headers: active.auth });
  expect([refused.status(), await refused.json()]).toEqual([401, { error: 'revoked' }]);
  clean();
});
