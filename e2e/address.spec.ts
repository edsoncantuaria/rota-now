/* The address block: postal code first, free fields, and a pin that is never a dead end. */
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  address,
  expectAccessible,
  field,
  newBusiness,
  newCourier,
  openBoard,
  watch,
} from './helpers';

const STREET = 'Rua Cleudes da Silva';
const DROPOFF = 'Delivery address';

async function newLoad(page: Page): Promise<Locator> {
  await openBoard(page);
  await page.getByRole('button', { name: 'New load' }).click();
  const form = page.getByRole('dialog', { name: 'New load' });
  await form.getByLabel('Customer', { exact: true }).fill('Nina Prado');
  await form.getByLabel('Phone').fill('21988887777');
  return form;
}

const orders = async (page: Page) =>
  ((await (await page.request.get('/api/orders')).json()) as { orders: Record<string, unknown>[] })
    .orders;

async function create(page: Page, form: Locator): Promise<Record<string, unknown>> {
  await form.getByRole('button', { name: 'Create load' }).click();
  await expect(page.getByTestId('delivery-code')).toBeVisible();
  return (await orders(page))[0]!;
}

test.beforeEach(async ({ page }) => {
  await newBusiness(page);
});

test('the postal code fills the street, and notes reach the driver', async ({ page }) => {
  const clean = watch(page);
  const courier = await newCourier(page);
  const form = await newLoad(page);
  await field(form, DROPOFF, 'Number').fill('111');
  await field(form, DROPOFF, 'Complement').fill('Casa 2');
  await field(form, DROPOFF, 'Reference point').fill('Portão azul');
  await field(form, DROPOFF, 'CEP (postal code)').pressSequentially('21745680');
  await expect(field(form, DROPOFF, 'Street')).toHaveValue(STREET);
  await expect(field(form, DROPOFF, 'District')).toHaveValue('Jardim Sulacap');
  await expect(field(form, DROPOFF, 'City')).toHaveValue('Rio de Janeiro');
  await expect(field(form, DROPOFF, 'State')).toHaveValue('RJ');
  await expect(field(form, DROPOFF, 'CEP (postal code)')).toHaveValue('21745-680');
  await expect(field(form, DROPOFF, 'Number')).toBeFocused();
  await expect(field(form, DROPOFF, 'Number')).toHaveValue('111');

  const block = address(form, DROPOFF);
  await block.getByRole('button', { name: 'Locate on map' }).click();
  const summary = block.getByTestId('address-summary');
  await expect(summary).toContainText(`${STREET}, 111, Casa 2, Jardim Sulacap`);
  await expect(summary).toContainText('Portão azul');
  await expect(block.getByTestId('approximate')).toBeVisible();
  await expectAccessible(page);

  const order = await create(page, form);
  expect(order).toMatchObject({
    cep: '21745680',
    street: STREET,
    houseNumber: '111',
    complement: 'Casa 2',
    reference: 'Portão azul',
    dest: { lat: -22.88161, lng: -43.40538 },
  });
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click();
  await page.request.post(`/api/orders/${String(order.id)}/assign`, {
    data: { courierId: courier.id, expectedCourierId: null },
  });
  const home = await (await page.request.get('/api/courier/me', { headers: courier.auth })).json();
  expect(home.orders[0]).toMatchObject({ houseNumber: '111', reference: 'Portão azul' });
  clean();
});

test('an unknown postal code and a street off the map still end in a load', async ({ page }) => {
  const clean = watch(page);
  const form = await newLoad(page);
  const block = address(form, DROPOFF);
  await field(form, DROPOFF, 'CEP (postal code)').fill('99999999');
  await expect(block.getByTestId('cep-status')).toContainText(
    'Postal code not found. Fill in the fields below.',
  );
  await field(form, DROPOFF, 'Street').fill('Travessa Sem Mapa');
  await field(form, DROPOFF, 'Number').fill('S/N');
  await field(form, DROPOFF, 'City').fill('Rio de Janeiro');
  await block.getByRole('button', { name: 'Locate on map' }).click();
  await expect(block.getByTestId('place-status')).toContainText('Mark a nearby point to continue.');
  await expectAccessible(page);

  await block.getByRole('button', { name: 'Mark a nearby point' }).click();
  await block.getByTestId('map').click({ position: { x: 120, y: 90 } });
  await expect(block.getByTestId('address-summary')).toContainText('Point marked on the map');
  await expect(field(form, DROPOFF, 'Street')).toHaveValue('Travessa Sem Mapa');
  const order = await create(page, form);
  expect(order.address).toContain('Travessa Sem Mapa, S/N, ');
  expect(order.address).toContain('CEP 99999-999');
  clean();
});

test('a failed postal code lookup offers to try again', async ({ page }) => {
  let down = true;
  await page.route('**/api/geocode/cep?*', (route) =>
    down ? route.fulfill({ status: 502, json: { error: 'cep_unavailable' } }) : route.fallback(),
  );
  const form = await newLoad(page);
  const status = address(form, DROPOFF).getByTestId('cep-status');
  await field(form, DROPOFF, 'CEP (postal code)').fill('21745680');
  await expect(status).toContainText('Postal code lookup failed.');
  await expect(field(form, DROPOFF, 'Street')).toBeEditable();
  down = false;
  await status.getByRole('button', { name: 'Try again' }).click();
  await expect(field(form, DROPOFF, 'Street')).toHaveValue(STREET);
});

test('suggests only the typed street and keeps the typed number', async ({ page }) => {
  const form = await newLoad(page);
  const block = address(form, DROPOFF);
  await field(form, DROPOFF, 'Number').fill('111');
  await field(form, DROPOFF, 'Street').pressSequentially(STREET);
  const right = block.getByRole('button', { name: new RegExp(`${STREET}, 111`) });
  await expect(right).toBeVisible();
  await expect(block.getByRole('button', { name: /Zacarias|Abel/ })).toHaveCount(0);
  await right.click();
  await expect(field(form, DROPOFF, 'Number')).toHaveValue('111');
  await expect(block.getByTestId('approximate')).toBeVisible();
  // Another number on the same street keeps the street-level pin; another street drops it.
  await field(form, DROPOFF, 'Number').fill('222');
  await expect(block.getByTestId('address-summary')).toContainText('222');
  await field(form, DROPOFF, 'Street').fill('Rua Outra');
  await expect(block.getByTestId('address-summary')).toHaveCount(0);
});

test('a failed search keeps the fields and offers to try again or use the map', async ({
  page,
}) => {
  let down = true;
  await page.route('**/api/geocode?*', (route) =>
    down ? route.fulfill({ status: 502, json: { error: 'geocode_failed' } }) : route.fallback(),
  );
  const form = await newLoad(page);
  const block = address(form, DROPOFF);
  await field(form, DROPOFF, 'City').fill('Rio de Janeiro');
  await field(form, DROPOFF, 'Street').fill(STREET);
  const failure = block.getByRole('alert').filter({ hasText: 'Address search is unavailable' });
  await expect(failure).toBeVisible();
  await expect(field(form, DROPOFF, 'Street')).toHaveValue(STREET);
  down = false;
  await failure.getByRole('button', { name: 'Try again' }).click();
  await expect(block.getByTestId('address-summary')).toContainText(STREET);
});

test('the planner and saved places use the same fields', async ({ page }) => {
  await openBoard(page);
  await page.getByRole('button', { name: 'Planner', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Route Planner' });
  await field(panel, 'Start point A', 'CEP (postal code)').fill('21745680');
  await expect(field(panel, 'Start point A', 'Street')).toHaveValue(STREET);
  await address(panel, 'Start point A').getByRole('button', { name: 'Locate on map' }).click();
  await expect(page.getByTestId('map-pin')).toHaveCount(1);
  await expect(panel.getByRole('button', { name: 'Continue' })).toBeEnabled();
});
