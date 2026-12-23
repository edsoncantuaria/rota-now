import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { newBusiness, newCourier, openBoard, watch, field } from './helpers';

const HERE = { latitude: -22.9068, longitude: -43.1729 };

test('the logo of a signed-in account goes to the board, never to the landing page', async ({
  page,
}) => {
  await newBusiness(page);
  await openBoard(page);
  await page.getByRole('link', { name: 'RotaNow' }).click();
  await expect(page).toHaveURL(/\/app$/);
});

test('a new account has no place until it registers one', async ({ page }) => {
  await newBusiness(page, { places: false });
  await openBoard(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'Depots & pickup points' }).click();
  await expect(page.getByTestId('stores-empty')).toHaveText(
    'Register the first depot or pickup point.',
  );
});

test('shows the dispatcher on the map and uses the position as the start point', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(HERE);
  await newBusiness(page);
  await openBoard(page);
  await page.getByRole('button', { name: 'My location' }).click();
  await expect(page.getByTestId('map-me')).toBeVisible();
  await page.getByRole('button', { name: 'Planner', exact: true }).click();
  await page
    .getByRole('group', { name: 'How to set Start point A' })
    .getByRole('button', { name: 'Device location' })
    .click();
  await page.getByRole('button', { name: 'Type address' }).first().click();
  await expect(field(page, 'Start point A', 'Street')).toHaveValue('Rua do Catete');
  await expect(field(page, 'Start point A', 'Number')).toHaveValue('310');
  await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled();
});

test('badges a driver with a simulated location and filters the fleet by vehicle', async ({
  page,
}) => {
  const clean = watch(page);
  await newBusiness(page);
  const courier = await newCourier(page);
  const res = await page.request.post('/api/courier/positions', {
    headers: courier.auth,
    data: {
      points: [{ id: randomUUID(), lat: -22.9068, lng: -43.1729, at: Date.now(), isMocked: true }],
    },
  });
  expect(res.status()).toBe(200);
  await openBoard(page);
  await page.getByRole('button', { name: /^Drivers/ }).click();
  const row = page.getByTestId('queue-courier');
  await expect(row.getByTestId('gps-mock_gps')).toHaveText('Suspected fake GPS');
  await page.getByRole('button', { name: 'Truck', exact: true }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole('button', { name: 'Motorcycle', exact: true }).click();
  await expect(row).toHaveCount(1);
  await row.click();
  await expect(page.getByRole('dialog', { name: courier.name })).toContainText(
    'Suspected fake GPS',
  );
  clean();
});

test('keeps the main sections reachable on a phone and lets a notice be dismissed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await newBusiness(page);
  await openBoard(page);
  const nav = page.getByRole('navigation', { name: 'Main sections' });
  await nav.getByRole('button', { name: 'Planner' }).click();
  await expect(nav.getByRole('button', { name: 'Planner' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.getByRole('button', { name: 'Close' }).click();
  // On a phone the bar has no room for the button, so it lives in the menu.
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'Optimize routes' }).click();
  const toast = page.getByTestId('toasts').getByRole('alert');
  await expect(toast).toHaveText('No open load to optimize.');
  await toast.getByRole('button', { name: 'Dismiss' }).click();
  await expect(toast).toHaveCount(0);
});
