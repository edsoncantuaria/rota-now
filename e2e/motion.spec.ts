import { expect, test } from '@playwright/test';
import { newBusiness, newCourier, openBoard, sendPosition, watch } from './helpers';

test.beforeEach(async ({ page }) => {
  await newBusiness(page);
});

test('a closed drawer is gone at once and only an inert copy fades out', async ({ page }) => {
  const clean = watch(page);
  await openBoard(page);
  await page.goto('/app?panel=planner');
  const drawer = page.getByRole('dialog', { name: 'Route Planner' });
  await expect(drawer).toBeVisible();
  // Records every copy as it is added: it only lives for a moment.
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { ghosts: seen });
    new MutationObserver((records) => {
      for (const node of records.flatMap((r) => [...r.addedNodes]))
        if (node instanceof HTMLElement && node.classList.contains('ghost'))
          seen.push(
            `${node.inert}:${node.querySelectorAll('[data-testid],[id],[role]').length}:${getComputedStyle(node).animationName}`,
          );
    }).observe(document.body, { childList: true, subtree: true });
  });
  await drawer.getByRole('button', { name: 'Close' }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.locator('.ghost')).toHaveCount(0);
  const ghosts = await page.evaluate(() => (window as unknown as { ghosts: string[] }).ghosts);
  expect(ghosts).toEqual(['true:0:leave-left']);
  clean();
});

test('a driver marker is updated in place, and its state icons change with the state', async ({
  page,
}) => {
  const clean = watch(page);
  const courier = await newCourier(page, 'Ana First');
  await openBoard(page);
  const marker = page.getByTestId('map-courier');
  await expect(marker).toHaveCount(1);
  await marker.evaluate((node) => Object.assign(node, { kept: true }));
  await sendPosition(page.request, courier, { lat: -22.9095, lng: -43.1741 });
  await expect(marker).toHaveAttribute('data-lat', '-22.90950');
  expect(await marker.evaluate((node) => (node as { kept?: boolean }).kept)).toBe(true);

  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  const path = () => menu.locator('svg path').evaluateAll((p) => p.map((n) => n.getAttribute('d')));
  const closed = await path();
  await menu.click();
  await expect.poll(path).not.toEqual(closed);
  clean();
});

test('reduced motion: nothing moves and no copy is left behind', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openBoard(page);
  await page.goto('/app?panel=planner');
  const drawer = page.getByRole('dialog', { name: 'Route Planner' });
  await expect(drawer).toBeVisible();
  expect(
    await drawer.evaluate((node) => parseFloat(getComputedStyle(node).animationDuration)),
  ).toBeLessThan(0.001);
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.querySelector('.ghost')) document.body.dataset.ghost = 'yes';
    }).observe(document.body, { childList: true, subtree: true });
  });
  await drawer.getByRole('button', { name: 'Close' }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.locator('body')).not.toHaveAttribute('data-ghost', 'yes');
});
