import { expect, test } from '@playwright/test';
import { inviteCourier, openBoard, registerBusiness, watch } from './helpers';

const fillOrder = async (
  page: import('@playwright/test').Page,
  address = 'R. das Acácias, 120',
) => {
  await page.locator('#f-customer').fill('Helena Moura');
  await page.locator('#f-customerPhone').fill('(21) 98888-7777');
  await page.locator('#f-address').fill(address);
};

test('validates the new-order form before creating anything', async ({ page }, info) => {
  const clean = watch(page, info);
  await registerBusiness(page);
  await openBoard(page);
  await page.getByRole('button', { name: 'Novo pedido' }).click();
  await page.getByRole('button', { name: 'Criar pedido' }).click();
  await expect(page.locator('#f-customer')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#f-address')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('.modal')).toBeVisible();
  clean();
});

test('creates an order and shows the code only once', async ({ page }, info) => {
  const clean = watch(page, info);
  await registerBusiness(page);
  await openBoard(page);
  await page.getByRole('button', { name: 'Novo pedido' }).click();
  await fillOrder(page);
  await page.getByRole('button', { name: 'Criar pedido' }).click();
  const code = (await page.locator('.modal .convite code').innerText()).trim();
  expect(code).toMatch(/^\d{4}$/);
  await page.getByRole('button', { name: 'Concluir' }).click();
  await expect(page.locator('.modal')).toHaveCount(0);
  await expect(page.locator('#lista')).toContainText('Helena Moura');
  clean();
});

test('pins the destination from the address search', async ({ page }, info) => {
  const clean = watch(page, info);
  const { cookie } = await registerBusiness(page);
  await openBoard(page);
  await page.getByRole('button', { name: 'Novo pedido' }).click();
  await page.locator('#f-busca-q').fill('praca xv de novembro');
  await expect(page.locator('.campo [role=option]').first()).toBeVisible();
  await page.locator('.campo [role=option]').first().click();
  await expect(page.locator('#f-address')).toHaveValue('Praça XV de Novembro, Centro');
  await expect(page.locator('#f-address ~ .micro, #f-address').last()).toBeVisible();
  await page.locator('#f-customer').fill('Helena Moura');
  await page.locator('#f-customerPhone').fill('(21) 98888-7777');
  await page.getByRole('button', { name: 'Criar pedido' }).click();
  await page.getByRole('button', { name: 'Concluir' }).click();
  const detail = await page.request.get('/api/orders', { headers: { cookie } });
  const { orders } = (await detail.json()) as {
    orders: { address: string; dest: { lat: number } }[];
  };
  expect(orders[0]?.address).toBe('Praça XV de Novembro, Centro');
  expect(orders[0]?.dest.lat).toBe(-22.9068);
  clean();
});

test('shows the empty state when nothing matches the address', async ({ page }, info) => {
  const clean = watch(page, info);
  await registerBusiness(page);
  await openBoard(page);
  await page.getByRole('button', { name: 'Novo pedido' }).click();
  await page.locator('#f-busca-q').fill('rua nada encontrada');
  await expect(page.locator('.campo .menu')).toContainText(/nenhum/i);
  await page.getByRole('button', { name: 'Cancelar' }).click();
  clean();
});

test('editing the address clears the pinned destination', async ({ page }, info) => {
  const clean = watch(page, info);
  await registerBusiness(page);
  await openBoard(page);
  await page.getByRole('button', { name: 'Novo pedido' }).click();
  await page.locator('#f-busca-q').fill('praca xv');
  await expect(page.locator('.campo [role=option]').first()).toBeVisible();
  await page.locator('.campo [role=option]').first().click();
  await page.locator('#f-address').fill('R. editinga, 10');
  await expect(page.locator('.campo [aria-live="polite"]')).toHaveText('');
  await page.getByRole('button', { name: 'Cancelar' }).click();
  clean();
});

test('cancels an order after the confirmation dialog', async ({ page }, info) => {
  const clean = watch(page, info);
  await registerBusiness(page);
  await openBoard(page);
  await page.getByRole('button', { name: 'Novo pedido' }).click();
  await fillOrder(page);
  await page.getByRole('button', { name: 'Criar pedido' }).click();
  await page.getByRole('button', { name: 'Concluir' }).click();
  await expect(page.locator('#inspetor')).toContainText('Helena Moura');
  await page.getByRole('button', { name: 'Mais ações do pedido' }).click();
  await page.getByRole('menuitem', { name: 'Cancelar pedido' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar pedido' }).click();
  await expect(page.locator('#inspetor')).toContainText(/cancelado/i);
  clean();
});

test('reassigns an order to another courier', async ({ page }, info) => {
  const clean = watch(page, info);
  const { cookie } = await registerBusiness(page);
  const first = await inviteCourier(page, cookie, 'Davi Arantes');
  const second = await inviteCourier(page, cookie, 'Bia Campos');
  await openBoard(page);
  await page.getByRole('button', { name: 'Novo pedido' }).click();
  await fillOrder(page);
  await page.getByRole('button', { name: 'Criar pedido' }).click();
  await page.getByRole('button', { name: 'Concluir' }).click();
  await page.getByRole('button', { name: 'Atribuir entregador' }).click();
  await page
    .locator('.modal')
    .getByRole('button', { name: /^Atribuir a/ })
    .click();
  await expect(page.locator('#inspetor')).toContainText('Coletando');
  await page.getByRole('button', { name: 'Trocar entregador' }).click();
  const row = page.locator('.modal [role=radio]', { hasText: 'Bia' });
  await row.click();
  await page
    .locator('.modal')
    .getByRole('button', { name: /^Atribuir a/ })
    .click();
  await expect(page.locator('#inspetor')).toContainText('Bia');
  void first;
  void second;
  clean();
});

test('live mode shows only play and connection; legend opens as a popover', async ({
  page,
}, info) => {
  const clean = watch(page, info);
  const { cookie } = await registerBusiness(page);
  await inviteCourier(page, cookie, 'Davi Arantes');
  await openBoard(page);
  // Sem pedido: inspetor some e a barra de replay some.
  await expect(page.locator('#inspetor')).toBeHidden();
  await expect(page.locator('.replay')).toBeHidden();
  // Legenda abre como popover e fecha.
  await page.locator('#legenda-btn').click();
  await expect(page.locator('#legenda')).toBeVisible();
  await page.locator('#legenda-btn').click();
  await expect(page.locator('#legenda')).toBeHidden();
  // Pedido atribuido = ao vivo: play/pausa na barra; conexao vive no topo.
  await page.getByRole('button', { name: 'Novo pedido' }).click();
  await fillOrder(page);
  await page.getByRole('button', { name: 'Criar pedido' }).click();
  await page.getByRole('button', { name: 'Concluir' }).click();
  await expect(page.locator('#inspetor')).toBeVisible();
  await page.getByRole('button', { name: 'Atribuir entregador' }).click();
  await page
    .locator('.modal')
    .getByRole('button', { name: /^Atribuir a/ })
    .click();
  await expect(page.locator('#inspetor')).toContainText('Coletando');
  await expect(page.locator('.replay')).toHaveAttribute('data-modo', 'vivo');
  await expect(page.locator('#play')).toBeVisible();
  await expect(page.locator('#conexao')).toBeVisible();
  await expect(page.locator('#vel')).toBeHidden();
  await expect(page.locator('.replay__regua')).toBeHidden();
  await expect(page.locator('.replay__tempo')).toBeHidden();
  await expect(page.locator('.replay__modo .abas')).toBeHidden();
  await expect(page.locator('#replay-id')).toHaveCount(0);
  // Concluidos nao tem mais aba na fila: ficam no Historico.
  await expect(page.locator('#abas')).not.toContainText('Feitos');
  clean();
});
