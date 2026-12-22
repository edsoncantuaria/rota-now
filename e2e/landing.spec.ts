import { expect, test } from '@playwright/test';
import { APK_URL } from '../playwright.config';
import { expectAccessible, mapReady, watch } from './helpers';

test('landing renders the live demo and re-sequences its route', async ({ page }) => {
  const clean = watch(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('one live map');
  const demo = page.getByTestId('demo');
  await demo.scrollIntoViewIfNeeded();
  await mapReady(page);
  await expect(demo.getByTestId('map-courier').first()).toBeVisible();
  await expect(page.getByTestId('demo-saved')).toHaveCount(0);
  await demo.getByRole('button', { name: 'Optimize route' }).click();
  await expect(page.getByTestId('demo-saved')).toContainText('4');
  await expect(page.getByRole('link', { name: 'Download the courier app' })).toHaveAttribute(
    'href',
    APK_URL,
  );
  await expect(page.getByText('R$49.90')).toBeVisible();
  await expectAccessible(page);
  clean();
});

test('language and theme change the whole page and persist', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Português' }).first().click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('mapa');
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('mapa');
  await page.getByRole('button', { name: 'Español' }).first().click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('mapa');
  await page.getByRole('button', { name: /tema/i }).first().click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expectAccessible(page);
});

test('landing fits a 390 px phone without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/', '/login', '/register']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      path,
    ).toBeLessThanOrEqual(390);
    await expectAccessible(page);
  }
});
