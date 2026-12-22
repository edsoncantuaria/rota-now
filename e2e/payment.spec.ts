import { expect, test, type Page } from '@playwright/test';
import { mercadoPagoSignature } from '../test/helpers/provider-double';
import { openBoard, registerBusiness, watch } from './helpers';

const SECRET = 'e2e-mp-secret';

const approveMp = async (page: Page) =>
  page.request.post('http://127.0.0.1:18897/mp-set', { data: { status: 'approved' } });

const hook = async (page: import('@playwright/test').Page, dataId: string, type = 'payment') => {
  const res = await page.request.post(`/api/webhooks/mercadopago?data.id=${dataId}&type=${type}`, {
    headers: {
      'x-signature': mercadoPagoSignature(SECRET, dataId, 'e2e-req'),
      'x-request-id': 'e2e-req',
    },
    data: { type, data: { id: dataId } },
  });
  return res.status();
};

const orderId = async (page: import('@playwright/test').Page, cookie: string) => {
  const res = await page.request.get('/api/orders', { headers: { cookie } });
  const { orders } = (await res.json()) as { orders: { id: string }[] };
  return orders[0]?.id ?? '';
};

const createOrderInUi = async (page: import('@playwright/test').Page) => {
  await page.getByRole('button', { name: 'Novo pedido' }).click();
  await page.locator('#f-customer').fill('Helena Moura');
  await page.locator('#f-customerPhone').fill('(21) 98888-7777');
  await page.locator('#f-address').fill('R. das Acácias, 120');
  await page.getByRole('button', { name: 'Criar pedido' }).click();
  await page.getByRole('button', { name: 'Concluir' }).click();
};

test('charges the fee with Pix and settles it on the webhook', async ({ page }, info) => {
  const clean = watch(page, info);
  await registerBusiness(page);
  await openBoard(page);
  await createOrderInUi(page);
  await page.locator('#lista .pedido').first().click();
  await page.getByRole('button', { name: 'Cobrar entrega' }).click();
  await page.getByRole('button', { name: 'Gerar cobrança' }).click();
  await expect(page.locator('.modal')).toContainText('Pix da entrega');
  await expect(page.locator('.modal .convite code')).toContainText('000201');
  await page.getByRole('button', { name: 'Concluir' }).click();
  await expect(page.locator('#inspetor')).toContainText('Taxa: R$ 9,00');

  await approveMp(page);
  expect(await hook(page, 'mp-e2e-1')).toBe(200);
  await expect(page.locator('#inspetor')).toContainText('R$ 9,00 de R$ 9,00 pago');
  await expect(page.getByRole('button', { name: 'Cobrar entrega' })).toHaveCount(0);
  clean();
});

test('accepts a part now and the rest later', async ({ page }, info) => {
  const clean = watch(page, info);
  const { cookie } = await registerBusiness(page);
  await openBoard(page);
  await createOrderInUi(page);
  await page.locator('#lista .pedido').first().click();
  await page.getByRole('button', { name: 'Cobrar entrega' }).click();
  await page.locator('#pay-amount').fill('4.00');
  await page.getByRole('button', { name: 'Gerar cobrança' }).click();
  await page.getByRole('button', { name: 'Concluir' }).click();

  await approveMp(page);
  expect(await hook(page, 'mp-e2e-1')).toBe(200);
  await expect(page.locator('#inspetor')).toContainText('R$ 4,00 de R$ 9,00 pago');
  await page.getByRole('button', { name: 'Cobrar entrega' }).click();
  await expect(page.locator('#pay-amount')).toHaveValue('5.00');
  await page.getByRole('button', { name: 'Gerar cobrança' }).click();
  await page.getByRole('button', { name: 'Concluir' }).click();
  expect(await hook(page, 'mp-e2e-1')).toBe(200);
  await expect(page.locator('#inspetor')).toContainText('R$ 9,00 de R$ 9,00 pago');
  const id = await orderId(page, cookie);
  const res = await page.request.get(`/api/payments/orders/${id}`, { headers: { cookie } });
  const data = (await res.json()) as { paidCents: number; payments: unknown[] };
  expect(data.paidCents).toBe(900);
  expect(data.payments).toHaveLength(2);
  clean();
});

test('sends card charges to the hosted checkout with installments', async ({ page }, info) => {
  const clean = watch(page, info);
  await registerBusiness(page);
  await page
    .context()
    .route('https://mp.test/**', (route) => route.fulfill({ status: 200, body: 'ok' }));
  await openBoard(page);
  await createOrderInUi(page);
  await page.locator('#lista .pedido').first().click();
  await page.getByRole('button', { name: 'Cobrar entrega' }).click();
  await page.getByRole('button', { name: 'Cartão (até 12x)' }).click();
  await page.getByRole('combobox', { name: 'Parcelas' }).click();
  await page.getByRole('option', { name: '3x' }).click();
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Gerar cobrança' }).click();
  const tab = await popup;
  expect(tab.url()).toContain('https://mp.test/checkout/');
  await tab.close();
  clean();
});

test('refuses webhooks with a bad signature', async ({ page }, info) => {
  const clean = watch(page, info);
  const { cookie } = await registerBusiness(page);
  await openBoard(page);
  await createOrderInUi(page);
  await page.locator('#lista .pedido').first().click();
  await page.getByRole('button', { name: 'Cobrar entrega' }).click();
  await page.getByRole('button', { name: 'Gerar cobrança' }).click();
  await page.getByRole('button', { name: 'Concluir' }).click();
  const id = await orderId(page, cookie);
  const res = await page.request.post('/api/webhooks/mercadopago?data.id=mp-e2e-1&type=payment', {
    headers: {
      'x-signature': mercadoPagoSignature('wrong-secret', 'mp-e2e-1', 'e2e-req'),
      'x-request-id': 'e2e-req',
    },
    data: { type: 'payment', data: { id: 'mp-e2e-1' } },
  });
  expect(res.status()).toBe(401);
  const payments = await page.request.get(`/api/payments/orders/${id}`, { headers: { cookie } });
  const data = (await payments.json()) as { paidCents: number };
  expect(data.paidCents).toBe(0);
  clean();
});

test('shows the subscription plan and starts the checkout', async ({ page }, info) => {
  const clean = watch(page, info);
  await registerBusiness(page);
  await page
    .context()
    .route('https://mp.test/**', (route) => route.fulfill({ status: 200, body: 'ok' }));
  await openBoard(page);
  await page.getByRole('button', { name: 'Mais opções da fila' }).click();
  await page.getByRole('menuitem', { name: 'Assinatura' }).click();
  await expect(page.locator('.modal')).toContainText('R$ 49,90');
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Assinar' }).click();
  const tab = await popup;
  expect(tab.url()).toContain('https://mp.test/subscription/');
  await tab.close();
  clean();
});
