import { expect, test, type Page } from '@playwright/test';
import { watch } from './helpers';

const inbox = async (page: Page): Promise<{ to: string; data: string }[]> => {
  const res = await page.request.get('http://127.0.0.1:18897/smtp-inbox');
  return (await res.json()) as { to: string; data: string }[];
};

test('recovers the password by e-mail, exports the data and deletes the account', async ({
  page,
}, info) => {
  const clean = watch(page, info);
  const email = 'lia@example.com';
  const registered = await page.request.post('/api/auth/register', {
    headers: { 'cf-connecting-ip': '10.9.9.9' },
    data: { business: 'Floricultura Lia', name: 'Lia', email, password: 'primeira-senha-1' },
  });
  expect(registered.status()).toBe(201);
  await page.context().clearCookies();

  await page.goto('/entrar.html#recuperar');
  await page.locator('#r-mail').fill(email);
  await page.locator('#p-recuperar button[type=submit]').click();
  await expect
    .poll(() => inbox(page).then((m) => m.length), { timeout: 20_000 })
    .toBe(1, 'the Worker should deliver the reset message over SMTP');
  const messages = await inbox(page);
  expect(messages[0]?.to).toBe(email);
  const link = messages[0]?.data.match(/http\S+reset=\w+/)?.[0] ?? '';

  await page.goto(link);
  await page.locator('#n-senha').fill('segunda-senha-2');
  await page.locator('#p-nova button[type=submit]').click();

  await expect(async () => {
    await page.goto('/entrar.html');
    await page.locator('#e-mail').fill(email);
    await page.locator('#e-senha').fill('segunda-senha-2');
    await page.locator('#p-entrar button[type=submit]').click();
    await page.waitForURL('**/painel*', { timeout: 4000 });
  }).toPass();

  await page.getByRole('button', { name: 'Mais opções da fila' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Exportar dados' }).click();
  expect((await download).suggestedFilename()).toBe('rodek-export.json');

  await page.getByRole('button', { name: 'Mais opções da fila' }).click();
  await page.getByRole('menuitem', { name: 'Apagar conta' }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.locator('#del-password').fill('errada');
  await dialog.getByRole('button', { name: 'Apagar tudo' }).click();
  await expect(dialog).toContainText('Senha incorreta');
  await dialog.locator('#del-password').fill('segunda-senha-2');
  await dialog.getByRole('button', { name: 'Apagar tudo' }).click();
  await page.waitForURL((url) => url.pathname === '/');

  const login = await page.request.post('/api/auth/login', {
    data: { email, password: 'segunda-senha-2' },
  });
  expect(login.status()).toBe(401);
  clean();
});
