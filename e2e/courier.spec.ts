import { expect, test } from '@playwright/test';
import jsQR from 'jsqr';
import {
  assign,
  expectAccessible,
  newBusiness,
  newCourier,
  newOrder,
  openBoard,
  PHOTO,
  sendPosition,
  watch,
} from './helpers';

test.beforeEach(async ({ page }) => {
  await newBusiness(page);
});

test('adds a courier, pairs by QR code, revokes it and keeps a photo', async ({ page }) => {
  const clean = watch(page);
  await openBoard(page);
  if (!(await page.getByTestId('queue').isVisible())) await page.getByTestId('show-queue').click();
  await page.getByRole('button', { name: /^Drivers/ }).click();
  await page.getByRole('button', { name: 'Add driver' }).click();
  const form = page.getByRole('dialog', { name: 'New driver' });
  await form.getByLabel('Name').fill('Rui Camargo');
  await form.getByLabel('Phone').fill('21977776666');
  await form.getByRole('button', { name: 'Add driver' }).click();

  const drawer = page.getByRole('dialog', { name: 'Rui Camargo' });
  await drawer.getByRole('button', { name: 'Generate pairing code' }).click();
  const code = (await drawer.getByTestId('pairing-code').innerText()).trim();
  expect(code).toMatch(/^[A-Z0-9-]{8,9}$/);
  const canvas = drawer.getByRole('img', { name: 'Pairing QR code' });
  await expect(async () => {
    const image = await canvas.evaluate((node: HTMLCanvasElement) => {
      const { data, width, height } = node
        .getContext('2d')!
        .getImageData(0, 0, node.width, node.height);
      return { data: Array.from(data), width, height };
    });
    const read = jsQR(new Uint8ClampedArray(image.data), image.width, image.height);
    expect(read?.data).toContain(code.replace('-', ''));
  }).toPass();
  await expectAccessible(page);

  await drawer.getByRole('button', { name: 'Revoke code' }).click();
  await expect(drawer.getByTestId('pairing')).toHaveCount(0);

  await drawer
    .locator('input[type="file"]')
    .setInputFiles({ name: 'rui.png', mimeType: 'image/png', buffer: PHOTO });
  const photo = drawer.getByRole('img', { name: 'Photo of Rui Camargo' });
  await expect(photo).toBeVisible();
  await drawer.getByRole('button', { name: 'Remove photo' }).click();
  await expect(photo).toHaveCount(0);

  await drawer.getByRole('button', { name: 'Remove driver' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove driver' }).click();
  await expect(page.getByTestId('queue-courier')).toHaveCount(0);
  clean();
});

test('courier positions move the pin live, without a reload', async ({ page }) => {
  const courier = await newCourier(page);
  await openBoard(page);
  await expect(page.getByTestId('connection')).toHaveAttribute('data-state', 'live');
  const pin = page.getByTestId('map-courier');
  await expect(pin).toHaveAttribute('data-lat', '-22.90680');
  await sendPosition(page.request, courier, { lat: -22.915, lng: -43.176 });
  await expect(pin).toHaveAttribute('data-lat', '-22.91500', { timeout: 8_000 });
});

test('a slower reload never puts a driver back where they were', async ({ page }) => {
  const courier = await newCourier(page);
  await openBoard(page);
  await expect(page.getByTestId('connection')).toHaveAttribute('data-state', 'live');
  const pin = page.getByTestId('map-courier');
  await expect(pin).toHaveAttribute('data-lat', '-22.90680');

  // The next reload reads the old position and only answers after the driver has moved.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let read = () => {};
  const wasRead = new Promise<void>((resolve) => (read = resolve));
  await page.route('**/api/orders', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    read();
    await held;
    await route.fulfill({ response });
  });
  await newOrder(page, 'Late Reload');
  await wasRead;
  await sendPosition(page.request, courier, { lat: -22.915, lng: -43.176 });
  await expect(pin).toHaveAttribute('data-lat', '-22.91500');
  release();
  await expect(page.getByTestId('queue-order').filter({ hasText: 'Late Reload' })).toBeVisible();
  await expect(pin).toHaveAttribute('data-lat', '-22.91500');
});

test('replays the planned route against what was traveled', async ({ page }) => {
  const courier = await newCourier(page);
  const order = await newOrder(page);
  await assign(page, order, courier);
  const plan = await page.request.post('/api/routes/plan', {
    data: {
      start: { lat: -22.9035, lng: -43.1736 },
      items: [],
      singles: [{ lat: -22.9312, lng: -43.1779, type: 'dropoff' }],
      returnToStart: false,
      save: true,
    },
  });
  expect(plan.status(), await plan.text()).toBe(200);
  const { planId } = (await plan.json()) as { planId: string };
  const sent = await page.request.post(`/api/routes/plans/${planId}/assign`, {
    data: { courierId: courier.id },
  });
  expect(sent.status()).toBe(200);
  for (const at of [
    { lat: -22.91, lng: -43.175 },
    { lat: -22.92, lng: -43.177 },
  ]) {
    await page.waitForTimeout(1100);
    await sendPosition(page.request, courier, at);
  }

  await openBoard(page);
  await page.getByTestId('map-courier').click();
  await page.getByRole('button', { name: 'Replay planned × traveled' }).click();
  const bar = page.getByTestId('replay');
  await expect(bar).toContainText('Planned');
  await expect(page.getByTestId('map')).toHaveAttribute('data-lines', '2');
  const slider = bar.getByRole('slider', { name: 'Replay time' });
  const end = await slider.inputValue();
  await slider.press('Home');
  expect(Number(await slider.inputValue())).toBeLessThan(Number(end));
  await bar.getByRole('button', { name: '16×' }).click();
  await bar.getByRole('button', { name: 'Play' }).click();
  await expect(slider).toHaveValue(end);
  await expectAccessible(page);
});
