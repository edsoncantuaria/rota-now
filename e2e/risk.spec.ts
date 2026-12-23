import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import {
  expectAccessible,
  newBusiness,
  newCourier,
  newOrder,
  openBoard,
  watch,
  field,
} from './helpers';

const DEST = { lat: -22.9312, lng: -43.1779 };

test.beforeEach(async ({ page }) => {
  await newBusiness(page);
});

/** A blocked square on the middle of the direct path between the first hub and the delivery. */
async function blockTheWay(page: Page, name: string): Promise<void> {
  const { stores } = (await (await page.request.get('/api/stores')).json()) as {
    stores: { lat: number; lng: number }[];
  };
  const lat = (stores[0]!.lat + DEST.lat) / 2;
  const lng = (stores[0]!.lng + DEST.lng) / 2;
  const r = 0.0012;
  const ring = [
    [lng - r, lat - r],
    [lng + r, lat - r],
    [lng + r, lat + r],
    [lng - r, lat + r],
    [lng - r, lat - r],
  ];
  const res = await page.request.post('/api/risk/zones', {
    headers: { origin: new URL(page.url()).origin },
    data: { name, level: 'block', geometry: { type: 'Polygon', coordinates: [ring] } },
  });
  expect(res.status(), await res.text()).toBe(201);
}

async function openOrder(page: Page, customer: string): Promise<void> {
  await openBoard(page);
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill(customer);
  await page
    .getByRole('option', { name: new RegExp(customer) })
    .first()
    .click();
}

test('compares the safe and the fastest route and names what was avoided', async ({ page }) => {
  await openBoard(page);
  const clean = watch(page);
  await newOrder(page, 'Route Compare');
  await blockTheWay(page, 'Closed block');
  await openOrder(page, 'Route Compare');
  await page.getByTestId('compare-routes').click();
  const compare = page.getByTestId('route-compare');
  await expect(compare.getByRole('table')).toBeVisible();
  await expect(compare.getByText('Zones avoided')).toBeVisible();
  await expect(compare.getByText('Closed block')).toBeVisible();
  // Short state on screen; engine and what it cannot do only after asking.
  await expect(compare.getByTestId('route-status')).toContainText('Estimated traffic');
  await expect(compare).not.toContainText(/osrm|limited mode|Engine/i);
  await compare.getByRole('button', { name: 'About this estimate' }).click();
  const info = compare.getByRole('dialog', { name: 'About this estimate' });
  await expect(info).toContainText('no live traffic');
  await expect(info).toContainText('computed as for a car');
  await expect(info).toContainText('Routing engine: osrm');
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(info).toHaveCount(0);
  // The record is masked and checked on the server without leaving the screen.
  const record = compare.getByTestId('audit-record');
  await expect(record).toContainText(/ra_••••••[\w-]{4}/);
  await expect(compare).not.toContainText(/ra_[\w-]{8,}/);
  await record.getByRole('button', { name: 'Validate' }).click();
  await expect(record).toContainText('Record valid and intact');
  await expect(record).toContainText('E2E Dispatch');
  await expect(record).toContainText(/Issued .*Dana Dispatcher/);
  await expect(compare).not.toContainText(/ra_[\w-]{8,}/);
  await expect(page.getByTestId('map')).not.toHaveAttribute('data-zones', '0');
  await expectAccessible(page);
  clean();
});

test('draws a company zone on the map and removes it through the app dialog', async ({ page }) => {
  await openBoard(page);
  await page.getByRole('button', { name: 'Risk', exact: true }).click();
  await page.getByLabel('Show risk zones').check();
  await page.getByRole('button', { name: 'Draw zone' }).click();
  for (const [x, y] of [
    [560, 380],
    [700, 370],
    [660, 520],
  ] as const)
    await page.mouse.click(x, y);
  await page.getByRole('textbox', { name: 'Name' }).fill('Night market');
  await page.getByRole('button', { name: 'Save zone' }).click();
  await expect(page.getByRole('button', { name: /^Night market/ })).toBeVisible();
  await expectAccessible(page);
  // Pointing at the zone names it with band, score and source.
  await page.mouse.move(640, 420);
  await page.mouse.move(642, 422);
  await expect(page.getByTestId('zone-tip')).toContainText('Night market');
  await expect(page.getByTestId('zone-tip')).toContainText(/score \d\.\d\d · Company zone/);
  await page.getByRole('button', { name: 'Remove: Night market' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('No zone drawn yet.')).toBeVisible();
});

test('previews, downloads and resizes the shipping label', async ({ page }) => {
  await openBoard(page);
  const clean = watch(page);
  await newOrder(page, 'Label Person');
  await openOrder(page, 'Label Person');
  await page.getByTestId('open-label').click();
  const modal = page.getByRole('dialog', { name: 'Shipping label' });
  const code = modal.getByTestId('label-code');
  await expect(code).toHaveText(/^RN1-\d+-[0-9A-F]{8}$/);
  await expect(modal.getByTestId('label-barcode')).toBeVisible();
  await expect(modal.getByTestId('label-qr')).toBeVisible();
  const value = (await code.textContent())!;
  await modal.getByText('Advanced', { exact: true }).click();
  const download = page.waitForEvent('download');
  await modal.getByRole('button', { name: 'Download ZPL' }).click();
  const zpl = await readFile((await (await download).path())!, 'utf8');
  expect(zpl).toContain('^XA');
  expect(zpl).toContain('^LL1199');
  expect(zpl).toContain(value);
  await modal.getByRole('button', { name: '100 × 50 mm' }).click();
  await expect(modal.getByRole('img', { name: value })).toHaveAttribute('viewBox', '0 0 799 400');
  await expectAccessible(page);
  clean();
});

test('creates a load picked up at a one-off address chosen on the map', async ({ page }) => {
  await openBoard(page);
  await page.getByRole('button', { name: 'New load' }).click();
  const modal = page.getByRole('dialog', { name: 'New load' });
  await modal.getByRole('textbox', { name: 'Customer', exact: true }).fill('Supplier Run');
  await modal.getByRole('textbox', { name: 'Phone' }).fill('21988887777');
  await modal.getByRole('button', { name: 'Other address' }).click();
  await modal.getByRole('textbox', { name: 'Customer or supplier (optional)' }).fill('Paper Co');
  await modal.getByRole('button', { name: 'Pick on map' }).first().click();
  await modal.getByTestId('map').click({ position: { x: 120, y: 90 } });
  // Back to typing to name the place; the pin chosen on the map stays.
  const pickup = modal.getByRole('group', { name: 'How to set Pickup address' });
  await pickup.getByRole('button', { name: 'Type address' }).click();
  await field(modal, 'Pickup address', 'Street').fill('Rua do Lavradio 70');
  // A number read from the first point does not follow another street.
  await expect(field(modal, 'Pickup address', 'Number')).toHaveValue('');
  await modal.getByRole('button', { name: 'Pick on map' }).last().click();
  await modal
    .getByTestId('map')
    .last()
    .click({ position: { x: 240, y: 110 } });
  await modal
    .getByRole('group', { name: 'How to set Delivery address' })
    .getByRole('button', { name: 'Type address' })
    .click();
  await field(modal, 'Delivery address', 'Street').fill('Rua do Catete 310');
  await modal.getByRole('button', { name: 'Create load' }).click();
  await expect(page.getByTestId('delivery-code')).toBeVisible();
});

test('shows a driver detour live, with reason, note and point on the map', async ({ page }) => {
  const courier = await newCourier(page);
  await openBoard(page);
  await expect(page.getByTestId('connection')).toHaveAttribute('data-state', 'live');
  const res = await page.request.post('/api/courier/detours', {
    headers: courier.auth,
    data: {
      clientId: 'e2e-detour-0001',
      category: 'danger',
      reason: 'barricade',
      note: 'Street closed by tires',
      lat: -22.91,
      lng: -43.175,
      at: Date.now(),
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  await page.getByRole('button', { name: /^Alerts: [1-9]/ }).click();
  const alert = page.getByTestId('alert-detour');
  await expect(alert).toContainText('left the route. Danger: Barricade');
  await expect(alert).toContainText('Street closed by tires');
  await expectAccessible(page);
  await alert.getByRole('button', { name: 'Confirm event' }).click();
  await alert.getByRole('button', { name: 'Show on map' }).click();
  await expect(page.getByTitle('Barricade').first()).toBeVisible();
});

test('guides a new account through the first three steps', async ({ page }) => {
  // A fresh account: nothing registered yet.
  await page.context().clearCookies();
  await newBusiness(page, { places: false });
  await openBoard(page);
  const list = page.getByTestId('checklist');
  await expect(list).toContainText('0/3');
  await newCourier(page);
  await page.reload();
  await expect(list).toContainText('1/3');
  await expect(list.getByText('Register a depot or store')).toBeVisible();
});

test('warns about a delivery inside a critical area and records the approval', async ({ page }) => {
  await openBoard(page);
  await newOrder(page, 'Critical Stop');
  const r = 0.0015;
  const ring = [
    [DEST.lng - r, DEST.lat - r],
    [DEST.lng + r, DEST.lat - r],
    [DEST.lng + r, DEST.lat + r],
    [DEST.lng - r, DEST.lat + r],
    [DEST.lng - r, DEST.lat - r],
  ];
  const res = await page.request.post('/api/risk/zones', {
    headers: { origin: new URL(page.url()).origin },
    data: { name: 'Around it', level: 'block', geometry: { type: 'Polygon', coordinates: [ring] } },
  });
  expect(res.status(), await res.text()).toBe(201);
  await openOrder(page, 'Critical Stop');
  await page.getByTestId('compare-routes').click();
  const alert = page.getByTestId('critical-destination');
  await expect(alert).toContainText('inside a critical zone');
  await expect(alert).toContainText('Suggested safe point: marked with S on the map');
  await expectAccessible(page);
  await alert.getByRole('button', { name: 'Approve route' }).click();
  await expect(alert).toContainText('Approval recorded.');
});

test('compares routes from the planner and prints the open loads in one batch', async ({
  page,
}) => {
  await openBoard(page);
  await newOrder(page, 'Batch One');
  await newOrder(page, 'Batch Two');
  await page.reload();
  await openBoard(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'Print labels' }).click();
  const modal = page.getByRole('dialog', { name: 'Shipping label' });
  await expect(modal.getByText('1 / 2')).toBeVisible();
  await modal.getByRole('button', { name: 'Next label' }).click();
  await expect(modal.getByText('2 / 2')).toBeVisible();
  await expect(page.locator('.print-label')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Optimize routes' }).click();
  await expect(page.getByTestId('plan-totals')).toBeVisible();
  await page.getByTestId('compare-routes').click();
  await expect(page.getByTestId('route-compare').getByRole('table')).toBeVisible();
});

test('says what is wrong with a record that cannot be validated, and lets it be retried', async ({
  page,
}) => {
  await openBoard(page);
  await newOrder(page, 'Bad Record');
  await openOrder(page, 'Bad Record');
  await page.getByTestId('compare-routes').click();
  const record = page.getByTestId('audit-record');
  const answer = (status: number, json: unknown) =>
    page.route('**/api/risk/audit/*/verify', (route) => route.fulfill({ status, json }), {
      times: 1,
    });
  for (const [status, json, text] of [
    [200, { valid: false, reason: 'not_found' }, 'Record not found in this company'],
    [200, { valid: false, reason: 'altered' }, 'content changed after it was issued'],
    [429, { error: 'too_many_attempts' }, 'Too many attempts'],
  ] as const) {
    await answer(status, json);
    await record.getByRole('button', { name: 'Validate' }).click();
    await expect(record).toContainText(text);
  }
});

test('explains a data source that still has no access', async ({ page }) => {
  // The local run has credentials for the double of Fogo Cruzado; this answer is one without them.
  await page.route('**/api/risk/providers', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { providers: { id: string }[] };
    const providers = body.providers.map((p) =>
      p.id === 'fogocruzado'
        ? { ...p, enabled: false, reason: 'missing_credentials', lastSyncAt: null }
        : p,
    );
    await route.fulfill({ response, json: { ...body, providers } });
  });
  await openBoard(page);
  await page.getByRole('button', { name: 'Risk', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Risk zones' });
  await expect(panel).toContainText('No access yet');
  await panel.getByRole('button', { name: 'No access yet' }).click();
  const info = panel.getByRole('dialog', { name: 'No access yet' });
  await expect(info).toContainText('set up on the server');
  // Fully inside the panel, not cut at its edge.
  await expect(info).toBeInViewport({ ratio: 1 });
  await expect(panel).not.toContainText(/\d{4}-\d{2}-\d{2}/);
});

test('shows every queue filter and every landing link without sideways scrolling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openBoard(page);
  await page.getByTestId('show-queue').click();
  const fits = (name: string) =>
    page.getByRole('navigation', { name }).evaluate((node) => node.scrollWidth <= node.clientWidth);
  expect(await fits('Order filters')).toBe(true);
  await page.goto('/');
  expect(await fits('RotaNow')).toBe(true);
});
