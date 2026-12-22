import { expect, test } from '@playwright/test';
import { signIn, watch } from './helpers';

const TILE_ORIGIN = 'http://127.0.0.1:18895';
const ADMIN = 'http://127.0.0.1:18897';

test('draws real tiles with attribution on the board', async ({ page }, info) => {
  const clean = watch(page, info, [TILE_ORIGIN]);
  await page.request.post(`${ADMIN}/tiles-reset`);
  await signIn(page);
  await expect(page.locator('.mapa-gl')).toBeVisible();
  await expect(page.locator('.maplibregl-ctrl-attrib-inner')).toContainText(
    '© OpenStreetMap contributors',
  );
  await expect
    .poll(
      async () => {
        const res = await page.request.get(`${ADMIN}/tiles-count`);
        const data = (await res.json()) as { count: number };
        return data.count;
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0);
  // The drawn city (its own street names) stays out when the tiles take over.
  await expect(page.locator('.mp-rotulo')).toHaveCount(0);
  await expect(page.locator('#legenda')).not.toContainText('Rota Horizonte');
  clean();
});
