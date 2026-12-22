import { expect, test } from '@playwright/test';
import { registerBusiness, watch } from './helpers';

test('registers, signs out and signs back in', async ({ page }, info) => {
  const clean = watch(page, info);
  await page.goto('/entrar.html#criar');
  await page.locator('#c-nome').fill('Loja do João Entregas');
  await page.locator('#c-pessoa').fill('João Prado');
  await page.locator('#c-mail').fill('joao@example.com');
  await page.locator('#c-senha').fill('uma-senha-boa-1');
  await page.locator('[name=accept]').check();
  await page.locator('#p-criar button[type=submit]').click();
  await page.waitForURL('**/painel*');

  await page.getByRole('button', { name: 'Mais opções da fila' }).click();
  await page.getByRole('menuitem', { name: 'Sair' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  await page.goto('/entrar.html');
  await page.locator('#e-mail').fill('joao@example.com');
  await page.locator('#e-senha').fill('uma-senha-boa-1');
  await page.locator('#p-entrar button[type=submit]').click();
  await page.waitForURL('**/painel*');
  clean();
});

test('refuses a second account with the same e-mail', async ({ page }, info) => {
  const clean = watch(page, info);
  const { email } = await registerBusiness(page);
  await page.context().clearCookies();
  await page.goto('/entrar.html#criar');
  await page.locator('#c-nome').fill('Outra Operação');
  await page.locator('#c-pessoa').fill('Outra Pessoa');
  await page.locator('#c-mail').fill(email);
  await page.locator('#c-senha').fill('uma-senha-boa-1');
  await page.locator('[name=accept]').check();
  await page.locator('#p-criar button[type=submit]').click();
  await expect(page.locator('#erro-criar')).toContainText(/já existe/i);
  await expect(page).toHaveURL(/\/entrar(\.html)?/);
  clean();
});

test('marks the fields that fail validation on sign-up', async ({ page }, info) => {
  const clean = watch(page, info);
  await page.goto('/entrar.html#criar');
  await page.locator('#p-criar button[type=submit]').click();
  await expect(page.locator('#c-nome')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#c-pessoa')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#c-mail')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#c-senha')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#erro-aceite')).toContainText(/localização/i);
  await expect(page).toHaveURL(/\/entrar(\.html)?/);
  clean();
});

test('the invite form rejects a short phone with a field error', async ({ page }, info) => {
  const clean = watch(page, info);
  await registerBusiness(page);
  await page.goto('/equipe.html');
  await page.getByRole('button', { name: 'Convidar' }).click();
  await page.locator('#c-name').fill('Fone Ruim');
  await page.locator('#c-phone').fill('999');
  await page.getByRole('button', { name: 'Gerar convite' }).click();
  await expect(page.locator('#c-phone')).toHaveAttribute('aria-invalid', 'true');
  clean();
});

test('the recover screen never reveals whether the e-mail exists', async ({ page }, info) => {
  const clean = watch(page, info);
  await page.goto('/entrar.html#recuperar');
  await page.locator('#r-mail').fill('nao-existe@example.com');
  await page.locator('#p-recuperar button[type=submit]').click();
  await expect(page.locator('#p-ok')).toBeVisible();
  const unknown = await page.locator('#ok-texto').innerText();
  await page.goto('/entrar.html#recuperar');
  await page.locator('#r-mail').fill('demo@rodek.test');
  await page.locator('#p-recuperar button[type=submit]').click();
  await expect(page.locator('#p-ok')).toBeVisible();
  expect(await page.locator('#ok-texto').innerText()).toBe(unknown);
  clean();
});

test('locks sign-in after repeated wrong passwords', async ({ page }, info) => {
  const clean = watch(page, info);
  const { email } = await registerBusiness(page);
  await page.context().clearCookies();
  await page.goto('/entrar.html');
  await page.locator('#e-mail').fill(email);
  for (let i = 0; i < 6; i += 1) {
    await page.locator('#e-senha').fill(`errada-${i}`);
    await page.locator('#p-entrar button[type=submit]').click();
    await expect(page.locator('#erro-login')).toContainText(/./);
  }
  await page.locator('#e-senha').fill('senha-e2e-123');
  await page.locator('#p-entrar button[type=submit]').click();
  await expect(page.locator('#erro-login')).toContainText(/muitas tentativas/i);
  await expect(page).toHaveURL(/\/entrar(\.html)?/);
  clean();
});
