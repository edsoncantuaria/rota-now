import { expect, test } from '@playwright/test';
import { createCourier, inviteCourier, openBoard, registerBusiness, watch } from './helpers';

const WIDTHS: [number, string][] = [
  [390, 'Téo Celular'],
  [768, 'Téo Tablet'],
  [1366, 'Téo Tela'],
  [1440, 'Téo Largo'],
];

/** One compact dispatch round at every supported width: sign in, create, assign, charge. */
for (const [width, courierName] of WIDTHS) {
  test(`dispatch round at ${width}px`, async ({ page }, info) => {
    const clean = watch(page, info);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    const { cookie } = await registerBusiness(page);
    await inviteCourier(page, cookie, courierName);
    await openBoard(page);
    await page.getByRole('button', { name: 'Novo pedido' }).click();
    await page.locator('#f-customer').fill('Helena Moura');
    await page.locator('#f-customerPhone').fill('(21) 98888-7777');
    await page.locator('#f-address').fill('R. das Acácias, 120');
    await page.getByRole('button', { name: 'Criar pedido' }).click();
    await page.getByRole('button', { name: 'Concluir' }).click();
    if (width <= 768) await page.locator('#lista .pedido').first().click();
    await page.getByRole('button', { name: 'Atribuir entregador' }).click();
    await page
      .locator('.modal')
      .getByRole('button', { name: /^Atribuir a/ })
      .click();
    await expect(page.locator('#inspetor')).toContainText('Coletando');
    await expect(page.getByRole('button', { name: 'Cobrar entrega' })).toBeVisible();
    await page.getByRole('button', { name: 'Cobrar entrega' }).click();
    await page.getByRole('button', { name: 'Gerar cobrança' }).click();
    await expect(page.locator('.modal')).toContainText('Pix da entrega');
    await page.getByRole('button', { name: 'Concluir' }).click();
    clean();
  });
}

test('the courier round works on a phone viewport (390px)', async ({ page }, info) => {
  const clean = watch(page, info);
  await page.setViewportSize({ width: 390, height: 844 });
  const { cookie } = await registerBusiness(page);
  const { id, invite } = await createCourier(page, cookie, 'Duda Mobile');
  await page.goto('/app.html');
  await page.locator('#invite').fill(invite);
  await page.locator('#consent').check();
  await page.locator('#start').click();
  await expect(page.locator('#refresh')).toBeVisible();
  const stores = (await (
    await page.request.get('/api/orders', { headers: { cookie } })
  ).json()) as {
    stores: { id: string }[];
  };
  const created = await page.request.post('/api/orders', {
    headers: { cookie },
    data: {
      customer: 'Ana Mobile',
      customerPhone: '21988887777',
      address: 'R. do Mercado, 10',
      region: 'centro',
      storeId: stores.stores[0]?.id,
    },
  });
  expect(created.status()).toBe(201);
  const { order } = (await created.json()) as { order: { id: string } };
  const assigned = await page.request.post(`/api/orders/${order.id}/assign`, {
    headers: { cookie },
    data: { courierId: id, expectedCourierId: null },
  });
  expect(assigned.status()).toBe(200);
  await page.locator('#refresh').click();
  await page.locator('#picked').click();
  await page.locator('#arrived').click();
  await expect(page.locator('.teclado')).toBeVisible();
  clean();
});
