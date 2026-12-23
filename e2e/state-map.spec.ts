import { expect, test, type Page } from '@playwright/test';
import { RJ_BOUNDS } from '../src/domain/region';
import { expectAccessible, newBusiness, newOrder, openBoard, watch } from './helpers';

interface View {
  west: number;
  south: number;
  east: number;
  north: number;
  zoom: number;
}

async function view(page: Page): Promise<View> {
  const raw = (await page.getByTestId('map').getAttribute('data-view')) ?? '';
  const [west, south, east, north, zoom] = raw.split(',').map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  return { west, south, east, north, zoom };
}

async function expectWholeState(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const seen = await view(page);
      return (
        seen.zoom < 9 &&
        seen.west <= RJ_BOUNDS.minLng &&
        seen.east >= RJ_BOUNDS.maxLng &&
        seen.south <= RJ_BOUNDS.minLat &&
        seen.north >= RJ_BOUNDS.maxLat
      );
    })
    .toBe(true);
}

test('the board opens on the whole state, with its districts on the risk layer', async ({
  page,
}) => {
  await newBusiness(page);
  await openBoard(page);
  const clean = watch(page);
  await expectWholeState(page);
  await page.getByRole('button', { name: 'Risk', exact: true }).click();
  await expect(page.getByTestId('source-reach')).toContainText('metro area only');
  const layer = page.waitForResponse((res) => res.url().includes('/api/risk/zones?bbox='));
  await page.getByLabel('Show risk zones').check();
  const { zones } = (await (await layer).json()) as { zones: { kind: string }[] };
  expect(zones.filter((z) => z.kind === 'cisp')).toHaveLength(137);
  await expect(page.getByTestId('map')).not.toHaveAttribute('data-zones', '0');
  clean();
});

test('"Fit" narrows to the operation and the state view brings the state back', async ({
  page,
}) => {
  await newBusiness(page);
  await newOrder(page, 'Centro Load');
  await openBoard(page);
  await expectWholeState(page);
  await page.getByRole('button', { name: 'Fit view' }).click();
  await expect.poll(async () => (await view(page)).zoom).toBeGreaterThan(11);
  await page.getByRole('button', { name: 'Whole state' }).click();
  await expectWholeState(page);
});

const PLACES = [
  { name: 'Queimados', from: [-22.7161, -43.5553], to: [-22.7192, -43.5521], live: true },
  { name: 'Petrópolis', from: [-22.505, -43.1786], to: [-22.512, -43.182], live: false },
] as const;

for (const { name, from, to, live } of PLACES)
  test(`a route in ${name} has statistics and says what reads it live`, async ({ page }) => {
    await newBusiness(page, { places: false });
    const store = { name: `CD ${name}`, address: name, lat: from[0], lng: from[1] };
    expect((await page.request.post('/api/stores', { data: store })).status()).toBe(201);
    await openBoard(page);
    const clean = watch(page);
    await newOrder(page, `${name} Load`, { address: name, destLat: to[0], destLng: to[1] });
    await page.request.get('/api/risk/providers');
    await openBoard(page);
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox').fill(`${name} Load`);
    await page
      .getByRole('option', { name: new RegExp(name) })
      .first()
      .click();
    await page.getByTestId('compare-routes').click();
    const panel = page.getByTestId('route-compare');
    await expect(panel.getByRole('table')).toBeVisible();
    await expect(panel.getByRole('columnheader', { name: 'No risk data' })).toHaveCount(0);
    const notice = panel.getByText('A stop is outside the metro area read live');
    await expect(notice).toHaveCount(live ? 0 : 1);
    await expect.poll(async () => (await view(page)).zoom).toBeGreaterThan(11);
    await expectAccessible(page);
    clean();
  });
