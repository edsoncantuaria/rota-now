import { expect, test, type Page } from '@playwright/test';
import {
  assign,
  expectAccessible,
  newBusiness,
  newCourier,
  newOrder,
  openBoard,
  watch,
  type TestCourier,
  type TestOrder,
} from './helpers';

test.beforeEach(async ({ page }) => {
  await newBusiness(page);
});

/** Two drivers in different places, each with one load. */
async function twoDrivers(page: Page) {
  const ana = await newCourier(page, 'Ana First');
  const beto = await newCourier(page, 'Beto Second', { lat: -22.93, lng: -43.18 });
  const anaOrder = await newOrder(page, 'Elis Nunes');
  const betoOrder = await newOrder(page, 'Caio Prado', { destLat: -22.9421, destLng: -43.1819 });
  await assign(page, anaOrder, ana);
  await assign(page, betoOrder, beto);
  return { ana, beto, anaOrder, betoOrder };
}

const pickDriver = async (page: Page, name: string) => {
  await page.getByRole('button', { name: /^Drivers/ }).click();
  await page.getByTestId('queue-courier').filter({ hasText: name }).click();
};

test('focuses one driver, switches the focus and returns to everyone', async ({ page }) => {
  const clean = watch(page);
  const { anaOrder, betoOrder } = await twoDrivers(page);
  await openBoard(page);
  const stopOf = (order: TestOrder) =>
    page.locator(`[data-testid="map-stop"][aria-label*="${order.label}"]`);
  await expect(stopOf(betoOrder).first()).toBeVisible();
  const couriers = page.getByTestId('map-courier');
  await expect(couriers).toHaveCount(2);

  await pickDriver(page, 'Ana First');
  await page.getByRole('button', { name: 'Show only this driver' }).click();
  await expect(page.getByRole('region', { name: 'Showing only Ana First' })).toBeVisible();
  await expect(couriers).toHaveCount(1);
  await expect(couriers).toHaveAttribute('aria-label', /Ana First/);
  await expect(stopOf(betoOrder)).toHaveCount(0);
  await expect(stopOf(anaOrder).first()).toBeAttached();
  await expectAccessible(page);

  // The other driver stays listed, muted; choosing them moves the focus.
  const other = page.getByTestId('queue-courier').filter({ hasText: 'Beto Second' });
  await expect(other).toHaveAttribute('data-off-map', 'true');
  await other.click();
  await expect(page.getByRole('region', { name: 'Showing only Beto Second' })).toBeVisible();
  await expect(couriers).toHaveAttribute('aria-label', /Beto Second/);

  await page.getByRole('button', { name: /^Loads/ }).click();
  await expect(page.getByTestId('queue-order')).toHaveCount(1);
  await expect(page.getByTestId('queue-order')).toContainText('Caio Prado');

  await page.getByRole('button', { name: 'Show all drivers' }).click();
  await expect(page.getByTestId('map-state')).toHaveCount(0);
  await expect(couriers).toHaveCount(2);
  await expect(page.getByTestId('queue-order')).toHaveCount(2);
  clean();
});

test('keeps focus and follow apart, and Escape leaves one at a time', async ({ page }) => {
  const clean = watch(page);
  await twoDrivers(page);
  await openBoard(page);
  await pickDriver(page, 'Ana First');
  await page.getByRole('button', { name: 'Show only this driver' }).click();
  const state = page.getByTestId('map-state');
  const follow = page.getByRole('button', { name: 'Follow', exact: true });

  // Following inside the focus keeps it; stopping the follow does not drop it.
  await follow.click();
  await expect(page.getByTestId('follow-bar')).toBeVisible();
  await expect(page.getByTestId('focus-bar')).toBeVisible();
  await expect(page.getByTestId('map-courier')).toHaveCount(1);
  await state.getByRole('button', { name: 'Stop following' }).click();
  await expect(page.getByTestId('follow-bar')).toHaveCount(0);
  await expect(page.getByTestId('focus-bar')).toBeVisible();

  // Dropping the focus keeps the follow.
  await follow.click();
  await state.getByRole('button', { name: 'Show all drivers' }).click();
  await expect(page.getByTestId('focus-bar')).toHaveCount(0);
  await expect(page.getByTestId('map-courier')).toHaveCount(2);
  await expect(page.getByTestId('map')).toHaveAttribute('data-following', 'true');

  // Escape: follow first, then the drawer, then the focus.
  await page.getByRole('button', { name: 'Show only this driver' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('follow-bar')).toHaveCount(0);
  await expect(page.getByTestId('focus-bar')).toBeVisible();
  await expect(page.getByTestId('driver-speed')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('driver-speed')).toHaveCount(0);
  await expect(page.getByTestId('focus-bar')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(state).toHaveCount(0);
  clean();
});

test('focus works on a phone with a reachable way out', async ({ page }) => {
  const clean = watch(page);
  await twoDrivers(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app');
  await page.evaluate(() => localStorage.setItem('rotanow.queue', '0'));
  await page.goto('/app');
  await openBoard(page);
  await page.getByTestId('show-queue').click();
  await pickDriver(page, 'Ana First');
  await page.getByRole('button', { name: 'Show only this driver' }).click();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('map-courier')).toHaveCount(1);
  const exit = page.getByRole('button', { name: 'Show all drivers' });
  await expect(exit).toHaveCount(1);
  expect((await exit.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectAccessible(page);
  await exit.click();
  await expect(page.getByTestId('map-courier')).toHaveCount(2);
  clean();
});

async function onRoute(page: Page): Promise<{ courier: TestCourier; order: TestOrder }> {
  const courier = await newCourier(page);
  const order = await newOrder(page);
  await assign(page, order, courier);
  const res = await page.request.post(`/api/courier/orders/${order.id}/en-route-pickup`, {
    headers: courier.auth,
  });
  expect(res.status()).toBe(200);
  return { courier, order };
}

async function answer(page: Page, courier: TestCourier, how: 'accept' | 'decline') {
  const { proposal } = (await (
    await page.request.get('/api/courier/route', { headers: courier.auth })
  ).json()) as { proposal: { id: string } };
  const res = await page.request.post(`/api/courier/route/proposals/${proposal.id}/${how}`, {
    headers: courier.auth,
    data: how === 'decline' ? { reason: 'no_capacity', note: 'Trunk is full' } : {},
  });
  expect(res.status(), await res.text()).toBe(200);
}

test('cancelling a load on route waits for the driver and shows each answer', async ({ page }) => {
  const clean = watch(page);
  const { courier, order } = await onRoute(page);
  await openBoard(page);
  await page.getByTestId('queue-order').filter({ hasText: order.label }).click();
  const drawer = page.getByRole('dialog', { name: 'Helena Test' });
  const propose = async () => {
    await drawer.getByRole('button', { name: 'Cancel load' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Marta Test is on route');
    await dialog.getByRole('button', { name: 'Propose to driver' }).click();
  };
  const change = drawer.getByTestId('route-change').first();

  await propose();
  await expect(change).toHaveAttribute('data-status', 'pending');
  await expect(change).toContainText('Answer until');
  // The only action left while waiting is withdrawing the proposal.
  await expect(drawer.getByRole('button', { name: 'Cancel load' })).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: 'Reassign' })).toHaveCount(0);
  await expectAccessible(page);

  await answer(page, courier, 'decline');
  await expect(change).toHaveAttribute('data-status', 'declined');
  await expect(change).toContainText('No room on board · Trunk is full');
  await expect(change).toContainText('The current route is unchanged.');

  await propose();
  await change.getByRole('button', { name: 'Withdraw proposal' }).click();
  await expect(change).toHaveAttribute('data-status', 'canceled');

  await propose();
  await expect(change).toHaveAttribute('data-status', 'pending');
  await answer(page, courier, 'accept');
  await expect(change).toHaveAttribute('data-status', 'accepted');
  await expect(drawer.getByText('Canceled', { exact: true })).toBeVisible();
  clean();
});

test('keeps one way to each action and keeps what was typed', async ({ page }) => {
  const clean = watch(page);
  await openBoard(page);

  // The planner has its own "load open loads"; the shortcut in the bar steps aside.
  const optimize = page.getByRole('button', { name: 'Optimize routes' });
  await expect(optimize).toBeVisible();
  await page.getByRole('button', { name: 'Planner', exact: true }).click();
  await expect(optimize).toHaveCount(0);
  await page.getByRole('button', { name: 'Operation', exact: true }).click();

  // Loads are exported as a spreadsheet here; the full JSON lives in Settings only.
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(page.getByRole('menuitem', { name: 'Export CSV' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Export JSON' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'New load' }).click();
  const modal = page.getByRole('dialog', { name: 'New load' });
  await modal.getByLabel('Customer').fill('Helena');
  await page.mouse.click(8, 8);
  await expect(modal.getByLabel('Customer')).toHaveValue('Helena');
  await modal.getByRole('button', { name: 'Cancel' }).click();
  await expect(modal).toHaveCount(0);
  clean();
});

test('a panel that fails to load offers to try again in place', async ({ page }) => {
  await openBoard(page);
  await page.route('**/api/team', (route) => route.abort());
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'Team' }).click();
  const failed = page.getByTestId('load-failed');
  await expect(failed).toContainText('No connection');
  await page.unroute('**/api/team');
  await failed.getByRole('button', { name: 'Try again' }).click();
  await expect(failed).toHaveCount(0);
});

test('says so when the focused driver leaves the fleet, with a way out', async ({ page }) => {
  const { ana } = await twoDrivers(page);
  await openBoard(page);
  await pickDriver(page, 'Ana First');
  await page.getByRole('button', { name: 'Show only this driver' }).click();
  expect((await page.request.delete(`/api/couriers/${ana.id}`)).status()).toBe(200);

  const state = page.getByTestId('map-state');
  await expect(state).toContainText('This driver is no longer in the fleet.');
  await state.getByRole('button', { name: 'Show all drivers' }).click();
  await expect(state).toHaveCount(0);
  await expect(page.getByTestId('map-courier')).toHaveCount(1);
});
