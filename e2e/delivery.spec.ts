import { expect, test, type Page } from '@playwright/test';
import {
  assign,
  driveToDoor,
  expectAccessible,
  newBusiness,
  newCourier,
  newOrder,
  openBoard,
  sendPosition,
  submitProof,
  watch,
  ORIGIN,
  field,
} from './helpers';

test.beforeEach(async ({ page }) => {
  await newBusiness(page);
});

async function openOrder(page: Page, customer: string) {
  await openBoard(page);
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill(customer);
  await page
    .getByRole('option', { name: new RegExp(customer) })
    .first()
    .click();
  return page.getByRole('dialog', { name: customer });
}

test('creates a delivery from an address search and shows its code once', async ({ page }) => {
  await openBoard(page);
  await page.getByRole('button', { name: 'New load' }).click();
  const form = page.getByRole('dialog', { name: 'New load' });
  await form.getByRole('button', { name: 'Create load' }).click();
  await expect(
    form.getByText('Locate the address on the map or mark a nearby point.'),
  ).toBeVisible();
  await expect(form.getByText('Enter the street.')).toBeVisible();
  await form.getByLabel('Customer').fill('Nina Prado');
  await form.getByLabel('Phone').fill('21988887777');
  await field(form, 'Delivery address', 'Street').fill('Catete');
  await form.getByRole('button', { name: /Rua do Catete/ }).click();
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Create load' }).click();
  await expect(page.getByTestId('delivery-code')).toHaveText(/^\d{4}$/);
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click();
  await expect(
    page
      .getByRole('navigation', { name: 'Order filters' })
      .getByRole('button', { name: /^Unassigned/ }),
  ).toContainText('1');
});

test('public tracking on a phone follows the courier until delivery', async ({ page, browser }) => {
  const courier = await newCourier(page);
  const order = await newOrder(page, 'Bia Torres');
  await assign(page, order, courier);

  const context = await browser.newContext({
    baseURL: ORIGIN,
    viewport: { width: 390, height: 844 },
    locale: 'en-US',
  });
  const phone = await context.newPage();
  const clean = watch(phone);
  await phone.goto(order.trackPath);
  await expect(phone.getByTestId('track-headline')).toHaveText('Driver assigned');
  await expect(phone.getByTestId('track-code')).toHaveText(order.code);
  // Before the drop-off leg there is a window and no courier on the map.
  await expect(phone.getByTestId('track-window')).toBeVisible();
  await expect(phone.getByTestId('track-not-live')).toBeVisible();
  await expect(phone.getByTestId('map-courier')).toHaveCount(0);
  for (const step of ['en-route-pickup', 'pickup', 'en-route-dropoff']) {
    const res = await page.request.post(`/api/courier/orders/${order.id}/${step}`, {
      headers: courier.auth,
    });
    expect(res.status()).toBe(200);
  }
  await expect(phone.getByTestId('map-courier')).toBeVisible();
  await expect(phone.getByTestId('map-courier')).toHaveAttribute('data-lat', '-22.90680');
  await expect(phone.getByTestId('map')).toHaveAttribute('data-lines', '1');
  await sendPosition(page.request, courier, { lat: -22.92, lng: -43.177 });
  await expect(phone.getByTestId('map-courier')).toHaveAttribute('data-lat', '-22.92000');
  const arrived = await page.request.post(`/api/courier/orders/${order.id}/arrive`, {
    headers: courier.auth,
  });
  expect(arrived.status()).toBe(200);
  await expect(phone.getByTestId('track-headline')).toHaveText('At the door');
  await expect(phone.getByTestId('eta')).toHaveText(/^\d{2}:\d{2}/);
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectAccessible(phone);

  await submitProof(page, order, courier);
  await expect(phone.getByTestId('track-headline')).toHaveText('Delivered');
  await expect(phone.getByText('Received by Front desk')).toBeVisible();
  await expect(phone.getByTestId('track-code')).toHaveCount(0);
  await expectAccessible(phone);

  await phone.goto('/track/this-token-does-not-exist');
  await expect(phone.getByTestId('invalid-link')).toContainText('not valid');
  await expectAccessible(phone);
  clean();
  await context.close();
});

test('proof of delivery with photo, signature and PIN appears in the order', async ({ page }) => {
  const courier = await newCourier(page);
  const order = await newOrder(page, 'Caio Luz');
  await assign(page, order, courier);
  const drawer = await openOrder(page, 'Caio Luz');
  await expect(
    drawer.getByText('Photo, signature and PIN appear here after delivery.'),
  ).toBeVisible();
  await driveToDoor(page, order, courier);
  await submitProof(page, order, courier);
  const pod = drawer.getByTestId('pod');
  await expect(pod).toContainText('Front desk');
  await expect(pod).toContainText('PIN confirmed');
  for (const name of ['Delivery photo', 'Recipient signature'])
    await expect
      .poll(() =>
        pod.getByRole('img', { name }).evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBeGreaterThan(0);
  await expectAccessible(page);
});

test('order chat is live in both directions', async ({ page }) => {
  const courier = await newCourier(page);
  const order = await newOrder(page, 'Duda Reis');
  await assign(page, order, courier);
  const drawer = await openOrder(page, 'Duda Reis');
  const chat = drawer.getByTestId('chat');
  await chat.getByRole('textbox').fill('Leave it at the front desk.');
  await chat.getByRole('button', { name: 'Send' }).click();
  await expect(chat.getByRole('listitem')).toContainText(['Leave it at the front desk.']);
  const inbox = await page.request.get(`/api/courier/orders/${order.id}/messages`, {
    headers: courier.auth,
  });
  expect(await inbox.text()).toContain('Leave it at the front desk.');
  const reply = await page.request.post(`/api/courier/orders/${order.id}/messages`, {
    headers: courier.auth,
    data: { body: 'Five minutes away.' },
  });
  expect(reply.status()).toBe(201);
  await expect(chat.getByRole('listitem').last()).toContainText('Five minutes away.');
});

test('late orders raise an exception that opens, reassigns and is acknowledged', async ({
  page,
}) => {
  const first = await newCourier(page, 'Ana First');
  await newCourier(page, 'Beto Second');
  const order = await newOrder(page, 'Elis Nunes', { dueAt: Date.now() - 12 * 60_000 });
  await assign(page, order, first);
  await openBoard(page);
  await page.getByRole('button', { name: /^Alerts: [1-9]/ }).click();
  const alert = page.getByTestId('alert-late');
  await expect(alert).toContainText(`${order.label}`);
  await expect(page.locator('.mk-stop.is-late')).toBeVisible();
  await expectAccessible(page);
  await alert.getByRole('button', { name: 'Acknowledge' }).click();
  await expect(alert).toContainText('Acknowledged');
  await alert.getByRole('button', { name: 'Reassign' }).click();
  await alert.getByRole('button', { name: /^Reassign:/ }).click();
  await alert.getByRole('option', { name: 'Beto Second' }).click();
  await expect(async () => {
    const res = await page.request.get(`/api/orders/${order.id}`);
    expect(
      ((await res.json()) as { order: { courier: { name: string } } }).order.courier.name,
    ).toBe('Beto Second');
  }).toPass();
});

test('cancelling asks in an app dialog and frees nothing when kept', async ({ page }) => {
  await newOrder(page, 'Fabi Lins');
  const drawer = await openOrder(page, 'Fabi Lins');
  await drawer.getByRole('button', { name: 'Cancel load' }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByRole('button', { name: 'Keep load' }).click();
  await expect(drawer.getByRole('button', { name: 'Cancel load' })).toBeVisible();
  await drawer.getByRole('button', { name: 'Cancel load' }).click();
  await dialog.getByRole('button', { name: 'Cancel load' }).click();
  await expect(drawer.getByText('Canceled', { exact: true })).toBeVisible();
});

test('charges a delivery fee by Pix through the payment provider', async ({ page }) => {
  await newOrder(page, 'Gil Porto');
  const drawer = await openOrder(page, 'Gil Porto');
  await drawer.getByRole('button', { name: 'Charge with Pix' }).click();
  await expect(drawer.getByRole('button', { name: 'Copy Pix code' })).toBeVisible();
});
