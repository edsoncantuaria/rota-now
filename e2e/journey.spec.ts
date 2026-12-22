/* Journey with data created through the real flow: courier with photo, partial charge,
 * cancel preserving what was paid, CSV export, and everything still there after re-login. */
import { expect, test, type Page } from '@playwright/test';
import { mercadoPagoSignature } from '../test/helpers/provider-double';
import { openBoard, registerBusiness, watch } from './helpers';

const SECRET = 'e2e-mp-secret';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const approveMp = async (page: Page) =>
  page.request.post('http://127.0.0.1:18897/mp-set', { data: { status: 'approved' } });

const hook = async (page: Page, dataId: string) => {
  const res = await page.request.post(`/api/webhooks/mercadopago?data.id=${dataId}&type=payment`, {
    headers: {
      'x-signature': mercadoPagoSignature(SECRET, dataId, 'e2e-req'),
      'x-request-id': 'e2e-req',
    },
    data: { type: 'payment', data: { id: dataId } },
  });
  return res.status();
};

const signInForm = async (page: Page, email: string, password: string) => {
  // The board can race this navigation with its own redirect to sign-in, so the
  // aborted navigation is not an error; what matters is the form being ready.
  await page.goto('/entrar.html').catch(() => {});
  await page.waitForSelector('#e-mail');
  await page.locator('#e-mail').fill(email);
  await page.locator('#e-senha').fill(password);
  await page.getByRole('button', { name: 'Entrar no painel' }).click();
  await page.waitForURL('**/painel*');
};

test('courier photo, partial payment, cancel keeps the paid part, CSV and relogin', async ({
  page,
}, info) => {
  const clean = watch(page, info);
  const { cookie, email } = await registerBusiness(page);
  await openBoard(page);

  // Courier created in the team screen, with a photo picked in the form.
  await page.goto('/equipe.html');
  await page.getByRole('button', { name: 'Convidar' }).click();
  await page.locator('.modal [name=name]').fill('Davi Foto');
  await page.locator('.modal [name=phone]').fill('(21) 97777-6666');
  await page
    .locator('.modal input[type=file]')
    .setInputFiles({ name: 'davi.png', mimeType: 'image/png', buffer: PNG });
  await page.getByRole('button', { name: 'Gerar convite' }).click();
  const invite = (await page.locator('.modal .convite code').textContent()) ?? '';
  await page.getByRole('button', { name: 'Concluir' }).click();
  await expect(page.locator('.lista .pedido, #lista li').first()).toContainText('Davi Foto');
  await page.locator('#lista .pedido').first().click();
  await expect(page.locator('#inspetor .avatar--img img').first()).toBeVisible();

  // The courier consents on the phone (the same call the app makes), so the board can assign.
  const enrolled = await page.request.post('/api/courier/enroll', {
    data: { invite, consent: true, consentVersion: '1' },
  });
  expect(enrolled.status()).toBe(201);
  const { token } = (await enrolled.json()) as { token: string };

  // Order created and assigned to that courier on the board.
  await page.goto('/painel.html');
  await page.getByRole('button', { name: 'Novo pedido' }).click();
  await page.locator('#f-customer').fill('Bruno Tavares');
  await page.locator('#f-customerPhone').fill('(21) 98888-4004');
  await page.locator('#f-address').fill('R. dos Ipês, 77');
  await page.getByRole('button', { name: 'Criar pedido' }).click();
  await page.getByRole('button', { name: 'Concluir' }).click();
  await page.locator('#lista .pedido').first().click();
  await page.getByRole('button', { name: 'Atribuir entregador' }).click();
  await page.locator('.op').first().click();
  await page
    .locator('.modal')
    .getByRole('button', { name: /^Atribuir/ })
    .click();
  await expect(page.locator('#inspetor')).toContainText('Davi');
  const label = (await page.locator('#inspetor .inspetor__topo h2').textContent()) ?? '';

  // The courier confirms pickup with the device token.
  const me = await page.request.get('/api/courier/me', {
    headers: { authorization: `Bearer ${token}` },
  });
  const view = (await me.json()) as { orders: { id: string }[] };
  expect(view.orders).toHaveLength(1);
  const order = view.orders[0];
  const picked = await page.request.post(`/api/courier/orders/${order.id}/pickup`, {
    headers: { authorization: `Bearer ${token}` },
    data: { holdingMs: 900 },
  });
  expect(picked.status()).toBe(200);

  // Partial charge (half of the fee), settled by the signed webhook.
  await page.locator('#lista .pedido').first().click();
  await page.getByRole('button', { name: 'Cobrar entrega' }).click();
  await page.locator('#pay-amount').fill('4.50');
  await page.getByRole('button', { name: 'Gerar cobrança' }).click();
  await page.getByRole('button', { name: 'Concluir' }).click();
  await approveMp(page);
  expect(await hook(page, 'mp-e2e-1')).toBe(200);
  await expect(page.locator('#inspetor')).toContainText('R$ 4,50 de R$ 9,00 pago');

  // Cancel keeps what was paid: the board keeps showing the paid part on the canceled order.
  await page.locator('#menu-ped').click();
  await page.getByRole('menuitem', { name: 'Cancelar pedido' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Cancelar pedido' }).click();
  await expect(page.locator('#inspetor')).toContainText('R$ 4,50 de R$ 9,00 pago');

  // CSV export answers with the delivered-only report (this order was canceled, so no row).
  const csv = await page.request.get('/api/orders/history.csv?period=all', { headers: { cookie } });
  expect(csv.status()).toBe(200);
  const body = await csv.text();
  expect(body).not.toMatch(/[a-f0-9]{64}/i);

  // Sign out and back in: the canceled order still shows what was paid.
  const out = await page.request.post('/api/auth/logout');
  if (!out.ok()) throw new Error(`logout falhou: ${out.status()}`);
  await signInForm(page, email, 'senha-e2e-123');
  await page.goto(`/painel.html?id=${label}`);
  await expect(page.locator('#inspetor')).toContainText('R$ 4,50 de R$ 9,00 pago');
  clean();
});
