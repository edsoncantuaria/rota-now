import { expect, test, type Page } from '@playwright/test';
import { createCourier, registerBusiness, watch } from './helpers';

const enroll = async (page: Page, invite: string, consent = true) => {
  await page.goto('/app.html');
  await page.locator('#invite').fill(invite);
  if (consent) await page.locator('#consent').check();
  await page.locator('#start').click();
};

const hold = async (button: import('@playwright/test').Locator) => {
  await button.dispatchEvent('pointerdown');
  await button.page().waitForTimeout(1200);
};

/** Creates an order and assigns it to the already-enrolled courier through the API. */
async function assignedOrder(page: Page, cookie: string, courierId: string): Promise<string> {
  const stores = (await (
    await page.request.get('/api/orders', { headers: { cookie } })
  ).json()) as {
    stores: { id: string }[];
  };
  const created = await page.request.post('/api/orders', {
    headers: { cookie },
    data: {
      customer: 'Ana Rota',
      customerPhone: '21988887777',
      address: 'R. do Mercado, 10',
      region: 'centro',
      storeId: stores.stores[0]?.id,
    },
  });
  expect(created.status()).toBe(201);
  const { order, deliveryCode } = (await created.json()) as {
    order: { id: string };
    deliveryCode: string;
  };
  const assigned = await page.request.post(`/api/orders/${order.id}/assign`, {
    headers: { cookie },
    data: { courierId, expectedCourierId: null },
  });
  expect(assigned.status()).toBe(200);
  return deliveryCode;
}

test('enrolls only with consent and a valid invite', async ({ page }, info) => {
  const clean = watch(page, info);
  await registerBusiness(page);
  await page.goto('/app.html');
  await expect(page.locator('#start')).toBeDisabled();
  await page.locator('#invite').fill('ROTA0000');
  await page.locator('#consent').check();
  await expect(page.locator('#start')).toBeEnabled();
  await page.locator('#start').click();
  await expect(page.locator('#enroll-msg')).toContainText(/inválido/i);
  clean();
});

test('pauses sharing from the app during a route', async ({ page }, info) => {
  const clean = watch(page, info);
  const { cookie } = await registerBusiness(page);
  const { id, invite } = await createCourier(page, cookie, 'Ciro Pausado');
  await enroll(page, invite);
  await expect(page.locator('#refresh')).toBeVisible();
  await assignedOrder(page, cookie, id);
  await page.locator('#refresh').click();
  await page.locator('#picked').click();
  await page.locator('#chip-share').click();
  await page.getByRole('button', { name: 'Parar de compartilhar' }).click();
  await expect(page.locator('#chip-share')).toContainText('Parado');
  const team = await page.request.get('/api/couriers', { headers: { cookie } });
  const { couriers } = (await team.json()) as { couriers: { sharing: boolean }[] };
  expect(couriers[0]?.sharing).toBe(false);
  clean();
});

test('counts the wrong delivery code and locks on the third', async ({ page }, info) => {
  const clean = watch(page, info);
  const { cookie } = await registerBusiness(page);
  const { id, invite } = await createCourier(page, cookie, 'Davi Arantes');
  await enroll(page, invite);
  await expect(page.locator('#refresh')).toBeVisible();
  await assignedOrder(page, cookie, id);
  await page.locator('#refresh').click();
  await page.locator('#picked').click();
  await page.locator('#arrived').click();
  for (const wrong of ['0000', '1111', '2222']) {
    for (const digit of wrong) await page.locator(`[data-t="${digit}"]`).click();
    await hold(page.locator('#hold'));
    await expect(page.locator('#msg-cod')).toContainText(/não confere|travada/i);
  }
  await expect(page.locator('#msg-cod')).toContainText(/travada/i);
  const queue = await page.request.get('/api/orders', { headers: { cookie } });
  const { orders } = (await queue.json()) as { orders: { locked: boolean }[] };
  expect(orders[0]?.locked).toBe(true);
  clean();
});

test('keeps positions queued offline and sends them back online', async ({ page }, info) => {
  const clean = watch(page, info);
  const { cookie } = await registerBusiness(page);
  const { id, invite } = await createCourier(page, cookie, 'Nino Offline');
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({ latitude: -22.9068, longitude: -43.1729 });
  await enroll(page, invite);
  await expect(page.locator('#refresh')).toBeVisible();
  await assignedOrder(page, cookie, id);
  await page.locator('#refresh').click();
  await page.locator('#picked').click();
  await expect(page.locator('#arrived')).toBeVisible();

  await page.context().setOffline(true);
  await page.context().setGeolocation({ latitude: -22.93, longitude: -43.23 });
  await page.context().setGeolocation({ latitude: -22.96, longitude: -43.28 });
  await expect(page.locator('#aviso')).toBeVisible();
  await page.context().setOffline(false);
  await expect
    .poll(
      async () => {
        const res = await page.request.get('/api/couriers', { headers: { cookie } });
        const { couriers } = (await res.json()) as { couriers: { lastSeenAt: number | null }[] };
        return couriers[0]?.lastSeenAt ?? 0;
      },
      { timeout: 20_000 },
    )
    .toBeGreaterThan(0);
  clean();
});
