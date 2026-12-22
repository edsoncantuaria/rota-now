import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signIn, watch } from './helpers';

const SIZES = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
];
const PUBLIC = ['/', '/entrar.html', '/app.html', '/missing.html'];
const PRIVATE = ['/painel.html', '/historico.html', '/equipe.html'];

async function inspect(page: Page, path: string) {
  await page.goto(path);
  await page.waitForTimeout(700);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${path} overflows`).toBeLessThanOrEqual(0);
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const serious = violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(serious, path).toEqual([]);
}

for (const size of SIZES) {
  test(`pages at ${size.width}px: no overflow, no serious axe issue, no console error`, async ({
    page,
  }, info) => {
    await page.setViewportSize(size);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const clean = watch(page, info);
    for (const path of PUBLIC) await inspect(page, path);
    await signIn(page);
    for (const path of PRIVATE) await inspect(page, path);
    clean();
  });
}

test('reduced motion shows the landing content at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('.revela:not(.on)')).toHaveCount(0);
});

test('dispatcher pages send visitors to sign-in', async ({ page }) => {
  await page.goto('/painel.html');
  await expect(page).toHaveURL(/entrar(\.html)?\?next=/);
});

test('the queue searches, filters and shows the empty state', async ({ page }, info) => {
  const clean = watch(page, info);
  await signIn(page);
  await page.locator('#q').fill('albuquerque');
  await expect(page.locator('#lista .pedido')).toHaveCount(1);
  await page.locator('#q').fill('nada com isso');
  await expect(page.locator('#lista')).toContainText('Nenhum pedido encontrado');
  await page.getByRole('button', { name: 'Limpar busca e filtro' }).click();
  await page.locator('[data-f="atraso"]').click();
  await expect(page.locator('#lista .pedido')).toHaveCount(1);
  clean();
});

test('the top band shows icon+label destinations, a count-free connection status and no queue counter', async ({
  page,
}, info) => {
  const clean = watch(page, info);
  await signIn(page);
  await page.goto('/painel.html');
  const nav = page.locator('.topo .nav');
  await expect(nav.locator('a svg')).toHaveCount(3);
  await expect(nav.locator('a').first()).toContainText('Ao vivo');
  // conexão no topo: ponto + texto, sem número
  const conn = page.locator('.topo #conexao');
  await expect(conn).toBeVisible();
  await expect(conn).not.toContainText(/\d/);
  // fila sem contador no cabeçalho (o número não mora na navegação)
  await expect(page.locator('#t-fila')).not.toContainText(/\d/);
  await expect(page.locator('#n-fila')).toHaveCount(0);
  clean();
});

test('the interface switches to English and Spanish', async ({ page }) => {
  await page.goto('/entrar.html');
  await page.locator('#idioma > button').click();
  await page.getByRole('menuitemradio', { name: 'English' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.locator('#idioma > button').click();
  await page.getByRole('menuitemradio', { name: 'Español' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
});
