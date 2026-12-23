import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, newBusiness, newOrder, openBoard, watch } from './helpers';

/** Set RISK_SHOTS to a folder to keep pictures of these screens. */
const SHOTS = process.env.RISK_SHOTS;
const MOBILE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

async function compare(page: Page, customer: string): Promise<void> {
  await openBoard(page);
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill(customer);
  await page
    .getByRole('option', { name: new RegExp(customer) })
    .first()
    .click();
  // The first look at the sources starts a reading when none is recent.
  await page.request.get('/api/risk/providers');
  await page.getByTestId('compare-routes').click();
  await expect(page.getByTestId('route-compare').getByRole('table')).toBeVisible();
}

async function shoot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  for (const [suffix, size] of Object.entries({ desktop: DESKTOP, mobile: MOBILE })) {
    await page.setViewportSize(size);
    const parts = { alert: 'route-alert', buzz: 'buzz-card' };
    for (const [part, id] of Object.entries(parts)) {
      await page.getByTestId(id).scrollIntoViewIfNeeded();
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${SHOTS}/${name}-${part}-${suffix}.png` });
    }
  }
  await page.setViewportSize(DESKTOP);
}

test('a Rio route shows the heuristic, the last reading, the sources and the mentions', async ({
  page,
}) => {
  await newBusiness(page);
  await openBoard(page);
  const clean = watch(page);
  await newOrder(page, 'Rio Transparency');
  await expect
    .poll(async () => {
      const res = await page.request.get('/api/risk/providers');
      const { providers } = (await res.json()) as {
        providers: { id: string; lastSyncAt: number | null }[];
      };
      return providers.find((p) => p.id === 'fogocruzado')?.lastSyncAt ?? null;
    })
    .not.toBeNull();
  await compare(page, 'Rio Transparency');
  const panel = page.getByTestId('route-compare');
  await expect(panel.getByTestId('route-heuristic')).toContainText('not a guarantee of safety');
  await expect(panel.getByTestId('last-sync')).not.toContainText('never');
  await expect(panel.getByTestId('route-sources')).toContainText('Fogo Cruzado: up to date');
  await expect(panel.getByRole('columnheader', { name: 'Lowest estimated risk' })).toBeVisible();
  await expect(panel.getByRole('columnheader', { name: 'Safe route' })).toHaveCount(0);
  await expect(panel.getByTestId('route-cameras')).toContainText('OpenStreetMap');
  const buzz = panel.getByTestId('buzz-card');
  await expect(buzz).toContainText('not verified');
  await expect(buzz.getByRole('link', { name: 'Fonte de teste' })).toBeVisible();
  await expect(buzz).toContainText('Checked at');
  await expectAccessible(page);
  await shoot(page, 'rio');
  clean();
});

test('a route outside the covered area says there is no data and is never safe', async ({
  page,
}) => {
  await newBusiness(page, { places: false });
  const store = { name: 'CD Sé', address: 'Praça da Sé, Centro', lat: -23.5505, lng: -46.6333 };
  expect((await page.request.post('/api/stores', { data: store })).status()).toBe(201);
  await openBoard(page);
  const clean = watch(page);
  await newOrder(page, 'Sao Paulo Load', {
    address: 'Av. Paulista, 1000, Bela Vista',
    destLat: -23.5647,
    destLng: -46.6527,
  });
  await compare(page, 'Sao Paulo Load');
  const panel = page.getByTestId('route-compare');
  await expect(panel.getByTestId('route-alert')).toContainText('No risk data for this region');
  await expect(panel.getByRole('columnheader', { name: 'No risk data' })).toBeVisible();
  await expect(panel.getByText('Safe route', { exact: true })).toHaveCount(0);
  await expectAccessible(page);
  await shoot(page, 'sao-paulo');
  clean();
});
