import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectAccessible, newBusiness, openBoard, watch } from './helpers';

const STREET = 'Rua Cleudes da Silva';
const typed = (number: number) => `${STREET} ${number}, Vila Militar, Rio de Janeiro`;
const found = (number: number) => `${STREET}, ${number}, Vila Militar, Rio de Janeiro`;

async function newLoad(page: Page): Promise<Locator> {
  await openBoard(page);
  await page.getByRole('button', { name: 'New load' }).click();
  return page.getByRole('dialog', { name: 'New load' });
}

const suggestion = (scope: Locator, number: number) =>
  scope.getByRole('button', { name: new RegExp(found(number)) });

test.beforeEach(async ({ page }) => {
  await newBusiness(page);
});

test('suggests while a numbered address is typed, and again when the number changes', async ({
  page,
}) => {
  const clean = watch(page);
  const form = await newLoad(page);
  const field = form.getByLabel('Delivery address', { exact: true });
  await field.pressSequentially(typed(111));
  await suggestion(form, 111).click();
  await expect(field).toHaveValue(found(111));
  await expect(form.getByText('Pin set · -22.88161, -43.40538')).toBeVisible();
  await expect(form.getByTestId('approximate')).toBeVisible();

  await field.fill(found(222));
  await expect(form.getByText(/Pin set/)).toHaveCount(0);
  await suggestion(form, 222).click();
  await expect(field).toHaveValue(found(222));
  await expect(form.getByText(/Pin set/)).toBeVisible();
  await expectAccessible(page);
  clean();
});

test('has a visible search button, and says when nothing is found', async ({ page }) => {
  const form = await newLoad(page);
  const field = form.getByLabel('Delivery address', { exact: true });
  const button = form.getByRole('button', { name: 'Search address: Delivery address' });
  await expect(button).toBeVisible();
  await field.fill(typed(111));
  await button.click();
  await expect(suggestion(form, 111)).toBeVisible();

  await field.fill('nada por aqui 10');
  await expect(form.getByTestId('place-status')).toContainText('No address found.');
  await expect(form.getByRole('button', { name: 'Pick on map' }).last()).toBeVisible();
});

test('a failed search keeps the text and offers to try again or use the map', async ({ page }) => {
  let down = true;
  await page.route('**/api/geocode?*', (route) =>
    down ? route.fulfill({ status: 502, json: { error: 'geocode_failed' } }) : route.fallback(),
  );
  const form = await newLoad(page);
  const field = form.getByLabel('Delivery address', { exact: true });
  await field.fill(typed(111));
  const failure = form.getByRole('alert').filter({ hasText: 'Address search is unavailable' });
  await expect(failure).toBeVisible();
  await expect(field).toHaveValue(typed(111));
  await failure.getByRole('button', { name: 'Pick on map' }).click();
  await expect(form.getByTestId('place-map')).toBeVisible();

  await form.getByRole('button', { name: 'Type address' }).last().click();
  await form.getByRole('button', { name: 'Search address: Delivery address' }).click();
  await expect(failure).toBeVisible();
  down = false;
  await failure.getByRole('button', { name: 'Try again' }).click();
  await suggestion(form, 111).click();
  await expect(form.getByText(/Pin set/)).toBeVisible();
});

test('the planner suggests a numbered start by itself', async ({ page }) => {
  await openBoard(page);
  await page.getByRole('button', { name: 'Planner', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Route Planner' });
  const start = panel.getByRole('textbox', { name: 'Start point A', exact: true });
  await start.pressSequentially(typed(111));
  await suggestion(panel, 111).click();
  await expect(start).toHaveValue(found(111));
  await expect(panel.getByTestId('approximate')).toBeVisible();
  await expect(page.getByTestId('map-pin')).toHaveCount(1);
});
