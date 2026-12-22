import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  assign,
  expectAccessible,
  newBusiness,
  newCourier,
  newOrder,
  openBoard,
  watch,
} from './helpers';

async function openPlanner(page: Page): Promise<Locator> {
  await openBoard(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'Route Planner' }).click();
  return page.getByRole('dialog', { name: 'Route Planner' });
}

/** Types an address in a planner field and picks the first search result. */
async function place(panel: Locator, field: string, query: string): Promise<void> {
  const input = panel.getByRole('textbox', { name: field, exact: true });
  await input.fill(query);
  await input.press('Enter');
  await panel
    .getByRole('button', { name: new RegExp(query) })
    .last()
    .click();
}

const clockIn = (minutes: number): string => {
  const at = new Date(Date.now() + minutes * 60_000);
  return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
};

test.beforeEach(async ({ page }) => {
  await newBusiness(page);
});

test('round trip A to A with a pickup and delivery pair and a single stop', async ({ page }) => {
  const clean = watch(page);
  const panel = await openPlanner(page);
  await panel.getByRole('button', { name: 'Calculate best route' }).click();
  await expect(panel.getByRole('alert')).toHaveText('Set the start point.');
  await place(panel, 'Start point A', 'Praça XV');
  await panel.getByRole('button', { name: 'Add pair', exact: true }).click();
  await place(panel, 'Pickup 1', 'Rio Branco');
  await place(panel, 'Delivery 1', 'Catete');
  await panel.getByRole('button', { name: 'Add single stop' }).click();
  await place(panel, 'Single stop 1', 'Botafogo');
  await panel.getByRole('button', { name: 'Calculate best route' }).click();

  const rows = panel.getByTestId('timeline').getByRole('listitem');
  await expect(rows).toHaveCount(5);
  await expect(rows.last()).toContainText('Return to A');
  const texts = await rows.allInnerTexts();
  expect(texts.findIndex((t) => t.includes('Rio Branco'))).toBeLessThan(
    texts.findIndex((t) => t.includes('Catete')),
  );
  await expect(panel.getByTestId('plan-totals')).toContainText('km');
  await expect(page.getByTestId('map-pin')).toHaveCount(4);
  await expect(page.getByTestId('map')).toHaveAttribute('data-lines', '1');
  expect(Number(await page.getByTestId('map').getAttribute('data-line-points'))).toBeGreaterThan(5);
  await expectAccessible(page);
  clean();
});

test('ends at B, with a pair placed by clicking the map', async ({ page }) => {
  const panel = await openPlanner(page);
  await place(panel, 'Start point A', 'Praça XV');
  await panel.getByRole('button', { name: 'End at B' }).click();
  await place(panel, 'End point B', 'Botafogo');
  await panel.getByRole('button', { name: 'Add pair on map' }).click();
  await expect(panel.getByRole('status')).toHaveText('Click the map at the pickup');
  await page.mouse.click(900, 420);
  await expect(panel.getByRole('status')).toHaveText('Now click at the delivery');
  await page.mouse.click(1100, 560);
  await expect(panel.getByTestId('pair')).toHaveCount(1);
  await expect(panel.getByLabel('Delivery 1', { exact: true })).toHaveValue(/^-22\.\d+, -43\.\d+$/);
  await panel.getByRole('button', { name: 'Calculate best route' }).click();
  const rows = panel.getByTestId('timeline').getByRole('listitem');
  await expect(rows.last()).toContainText('Finish');
  await expect(page.getByTestId('map-pin')).toHaveCount(4);
});

test('time windows show waiting time and name the stop that cannot be met', async ({ page }) => {
  const panel = await openPlanner(page);
  await panel.getByRole('button', { name: 'Time windows' }).click();
  await place(panel, 'Start point A', 'Praça XV');
  await panel.getByRole('button', { name: 'Add pair', exact: true }).click();
  await place(panel, 'Pickup 1', 'Rio Branco');
  await place(panel, 'Delivery 1', 'Catete');
  await panel.getByLabel('Pickup 1: Ready from').fill(clockIn(45));
  await panel.getByRole('button', { name: 'Calculate best route' }).click();
  await expect(panel.getByTestId('timeline')).toContainText(/waits \d+ min/);

  await panel.getByLabel('Delivery 1: Due by').fill(clockIn(20));
  await panel.getByRole('button', { name: 'Calculate best route' }).click();
  await expect(panel.getByText('Some windows cannot be met.')).toBeVisible();
  await expect(panel.getByTestId('timeline')).toContainText(
    /Not feasible: arrives \d+ min after the limit/,
  );
});

test('saves a plan, sends it to the courier and shows the app receipt', async ({ page }) => {
  const courier = await newCourier(page);
  const panel = await openPlanner(page);
  await place(panel, 'Start point A', 'Praça XV');
  await panel.getByRole('button', { name: 'Add single stop' }).click();
  await place(panel, 'Single stop 1', 'Catete');
  await panel.getByRole('button', { name: 'Calculate best route' }).click();
  await panel.getByRole('button', { name: 'Save plan' }).click();
  await expect(panel.getByRole('button', { name: 'Saved', exact: true })).toBeDisabled();
  await panel.getByRole('button', { name: /^Send to courier/ }).click();
  await panel.getByRole('option', { name: courier.name }).click();
  await panel.getByRole('button', { name: 'Send route' }).click();
  await expect(panel.getByTestId('send-state')).toContainText('Waiting for the app');

  const route = await (
    await page.request.get('/api/courier/route', { headers: courier.auth })
  ).json();
  const { plan } = route as { plan: { id: string } };
  const ack = await page.request.post('/api/courier/route/ack', {
    headers: courier.auth,
    data: { planId: plan.id },
  });
  expect(ack.status()).toBe(200);
  await expect(panel.getByTestId('send-state')).toHaveText(`Received by ${courier.name}.`);
});

test('optimize routes loads the open orders into the planner', async ({ page }) => {
  const courier = await newCourier(page);
  await assign(page, await newOrder(page, 'First Customer'), courier);
  await newOrder(page, 'Second Customer', { destLat: -22.9421, destLng: -43.1819 });
  await openBoard(page);
  await page.getByRole('button', { name: 'Optimize routes' }).click();
  const panel = page.getByRole('dialog', { name: 'Route Planner' });
  await expect(panel.getByTestId('pair')).toHaveCount(2);
  await expect(panel.getByTestId('timeline')).toContainText('Second Customer');
});
