import { expect, test } from '@playwright/test';
import { ADMIN, expectAccessible, mapReady, openBoard, signIn, watch } from './helpers';

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('shows the live vector map with street routes, couriers and stops', async ({ page }) => {
  const clean = watch(page);
  await openBoard(page);
  await expect(page.getByTestId('connection')).toHaveAttribute('data-state', 'live');
  await expect(page.getByTestId('map-courier').first()).toBeVisible();
  await expect(page.getByTestId('map-stop').first()).toBeVisible();
  await expect(page.locator('.maplibregl-ctrl-attrib')).toBeVisible();
  // Street geometry from the routing service has more vertices than straight hops.
  const lines = page.getByTestId('map');
  await expect
    .poll(async () => Number(await lines.getAttribute('data-line-points')))
    .toBeGreaterThan(6);
  const tiles = await (await page.request.get(`${ADMIN}/tiles-count`)).json();
  expect((tiles as { count: number }).count).toBeGreaterThan(0);
  await expectAccessible(page);
  clean();
});

test('queue filters orders and opens the drawers on demand', async ({ page }) => {
  await openBoard(page);
  const queue = page.getByTestId('queue');
  await expect(queue.getByTestId('queue-order').first()).toBeVisible();
  await page.getByRole('button', { name: /^Closed/ }).click();
  await expect(queue.getByText('Delivered').first()).toBeVisible();
  await page.getByRole('button', { name: /^Unassigned/ }).click();
  await queue.getByTestId('queue-order').first().click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByTestId('track-link').getByRole('link')).toHaveAttribute(
    'href',
    /\/track\//,
  );
  await drawer.getByRole('button', { name: 'Assign driver' }).click();
  await expect(drawer.getByText('Closest drivers first')).toBeVisible();
  await expectAccessible(page);
  await drawer.getByRole('button', { name: 'Close' }).click();
  await queue.getByRole('button', { name: 'Hide queue' }).click();
  await expect(queue).toHaveCount(0);
  await page.getByTestId('show-queue').click();
  await expect(queue).toBeVisible();
});

test('command palette jumps to orders, couriers, stores and actions by keyboard', async ({
  page,
}) => {
  await openBoard(page);
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette.getByRole('option', { name: 'New load' })).toBeVisible();
  await expectAccessible(page);
  await palette.getByRole('combobox').fill('Helena');
  await expect(palette.getByRole('option').first()).toContainText('Helena Moura');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Helena Moura' })).toBeVisible();

  await page.keyboard.press('Control+k');
  await palette.getByRole('combobox').fill('Quintela');
  await expect(palette.getByRole('option', { name: /Marta Quintela/ }).first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Marta Quintela' })).toBeVisible();

  await page.keyboard.press('Control+k');
  await palette.getByRole('combobox').fill('CD');
  await palette
    .getByRole('option', { name: /CD Botafogo/ })
    .last()
    .click();
  await expect(page.getByTestId('map-pin')).toBeVisible();

  await page.keyboard.press('Control+k');
  await palette.getByRole('combobox').fill('Route Planner');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Route Planner' })).toBeVisible();
});

test('dark theme swaps the map style and languages switch in place', async ({ page }) => {
  await openBoard(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Switch light and dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByTestId('map')).toHaveAttribute('data-style', 'dark');
  await mapReady(page);
  await page.keyboard.press('Escape');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Português' }).click();
  await expect(page.getByRole('button', { name: 'Nova carga' })).toBeVisible();
  await page.getByRole('button', { name: 'Español' }).click();
  await expect(page.getByRole('button', { name: 'Nueva carga' })).toBeVisible();
});

test('phone layout keeps the map and offers queue and planner', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => localStorage.setItem('rotanow.queue', '0'));
  await page.goto('/app');
  await openBoard(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByTestId('show-queue').click();
  await page.getByTestId('queue-order').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expectAccessible(page);
});
