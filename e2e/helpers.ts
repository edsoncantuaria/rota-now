import AxeBuilder from '@axe-core/playwright';
import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { ADMIN_PORT, PORT, TILE_PORT } from '../playwright.config';

export const DEMO = { email: 'demo@rotanow.test', password: 'demo-rotanow-2026' };
export const ORIGIN = `http://127.0.0.1:${PORT}`;
export const ADMIN = `http://127.0.0.1:${ADMIN_PORT}`;

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGPgqo7CihiGlgQAtQM3wdsRl0kAAAAASUVORK5CYII=';
export const PHOTO = Buffer.from(PNG, 'base64');
const SIGNATURE = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="220" height="80"><path d="M8 62C40 8 70 78 110 34S170 12 212 54" fill="none" stroke="#11161c" stroke-width="3"/></svg>',
).toString('base64');

/** Fails the test on page errors, console errors or any request to the outside world. */
export function watch(page: Page): () => void {
  const problems: string[] = [];
  const allowed = [ORIGIN, `http://127.0.0.1:${TILE_PORT}`];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => {
    // Failed API calls are expected on validation paths and are asserted on screen.
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource'))
      problems.push(m.text());
  });
  page.on('request', (r) => {
    const url = r.url();
    if (!/^(data|blob):/.test(url) && !allowed.some((origin) => url.startsWith(origin)))
      problems.push(`external request: ${url}`);
  });
  return () => expect(problems).toEqual([]);
}

export async function expectAccessible(page: Page): Promise<void> {
  // Entry animations fade text in; measure contrast once they are over.
  await page.waitForTimeout(600);
  const results = await new AxeBuilder({ page }).exclude('.maplibregl-canvas-container').analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(
    serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`),
  ).toEqual([]);
}

export async function signIn(page: Page, account = DEMO): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(account.email);
  await page.getByLabel('Password', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL('**/app');
}

/** The map is up and the operation has loaded. */
export async function mapReady(page: Page): Promise<void> {
  await expect(page.getByTestId('map')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
}

export async function openBoard(page: Page): Promise<void> {
  if (!page.url().endsWith('/app')) await page.goto('/app');
  await expect(page.getByTestId('ready')).toHaveText('ready');
  await mapReady(page);
}

/** A new business signed in on this page, with two places it registers itself. */
export async function newBusiness(
  page: Page,
  options: { places?: boolean } = {},
): Promise<{ email: string; password: string }> {
  const email = `e2e-${randomBytes(4).toString('hex')}@example.com`;
  const password = 'e2e-password-123';
  const res = await page.request.post('/api/auth/register', {
    headers: {
      'cf-connecting-ip': `10.${randomInt(1, 250)}.${randomInt(1, 250)}.${randomInt(1, 250)}`,
    },
    data: { business: 'E2E Dispatch', name: 'Dana Dispatcher', email, password },
  });
  expect(res.status()).toBe(201);
  if (options.places !== false)
    for (const data of [
      { name: 'Filial Centro', address: 'R. da Carioca, 45', lat: -22.9062, lng: -43.1784 },
      { name: 'CD Botafogo', address: 'R. Voluntários, 180', lat: -22.9522, lng: -43.1831 },
    ])
      expect((await page.request.post('/api/stores', { data })).status()).toBe(201);
  return { email, password };
}

export interface TestCourier {
  id: string;
  name: string;
  auth: { authorization: string; 'x-device-id': string };
}

/** Invites and enrolls a courier the way the app does, then reports one position. */
export async function newCourier(
  page: Page,
  name = 'Marta Test',
  at = { lat: -22.9068, lng: -43.1729 },
): Promise<TestCourier> {
  const created = await page.request.post('/api/couriers', {
    data: { name, phone: '21977776666', vehicle: 'moto' },
  });
  expect(created.status()).toBe(201);
  const { id, invite } = (await created.json()) as { id: string; invite: string };
  const enrolled = await page.request.post('/api/courier/enroll', {
    data: {
      invite,
      consent: true,
      consentVersion: '1',
      deviceId: 'test-phone-1',
      deviceName: 'Moto G54',
    },
  });
  expect(enrolled.status()).toBe(201);
  const { token } = (await enrolled.json()) as { token: string };
  const courier = {
    id,
    name,
    auth: { authorization: `Bearer ${token}`, 'x-device-id': 'test-phone-1' },
  };
  await sendPosition(page.request, courier, at);
  return courier;
}

export async function sendPosition(
  request: APIRequestContext,
  courier: TestCourier,
  at: { lat: number; lng: number },
): Promise<void> {
  const res = await request.post('/api/courier/positions', {
    headers: courier.auth,
    data: { points: [{ id: randomUUID(), ...at, accuracy: 6, at: Date.now() }], battery: 80 },
  });
  expect(res.status(), await res.text()).toBe(200);
}

export interface TestOrder {
  id: string;
  label: string;
  code: string;
  trackPath: string;
}

export async function newOrder(
  page: Page,
  customer = 'Helena Test',
  extra: Record<string, unknown> = {},
): Promise<TestOrder> {
  const { stores } = (await (await page.request.get('/api/stores')).json()) as {
    stores: { id: string }[];
  };
  const res = await page.request.post('/api/orders', {
    data: {
      customer,
      customerPhone: '21988887777',
      address: 'Rua do Catete, 310, Catete',
      region: 'largo',
      storeId: stores[0]!.id,
      destLat: -22.9312,
      destLng: -43.1779,
      ...extra,
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  const body = (await res.json()) as {
    order: { id: string; label: string; trackPath: string };
    deliveryCode: string;
  };
  return { ...body.order, code: body.deliveryCode };
}

export async function assign(page: Page, order: TestOrder, courier: TestCourier): Promise<void> {
  const res = await page.request.post(`/api/orders/${order.id}/assign`, {
    data: { courierId: courier.id, expectedCourierId: null },
  });
  expect(res.status(), await res.text()).toBe(200);
}

/** The courier app's happy path up to the door. */
export async function driveToDoor(
  page: Page,
  order: TestOrder,
  courier: TestCourier,
): Promise<void> {
  for (const step of ['en-route-pickup', 'pickup', 'en-route-dropoff', 'arrive']) {
    const res = await page.request.post(`/api/courier/orders/${order.id}/${step}`, {
      headers: courier.auth,
    });
    expect(res.status(), `${step}: ${await res.text()}`).toBe(200);
  }
}

export async function submitProof(
  page: Page,
  order: TestOrder,
  courier: TestCourier,
): Promise<void> {
  const res = await page.request.post(`/api/courier/orders/${order.id}/pod`, {
    headers: courier.auth,
    data: {
      pin: order.code,
      receivedBy: 'Front desk',
      photo: PNG,
      signature: `data:image/svg+xml;base64,${SIGNATURE}`,
      lat: -22.9312,
      lng: -43.1779,
    },
  });
  expect(res.status(), await res.text()).toBe(200);
}

/** One address block of a form, by its title. */
export const address = (scope: Page | Locator, title: string): Locator =>
  scope.getByRole('group', { name: title, exact: true });

/** One free field of an address block. */
export const field = (scope: Page | Locator, title: string, name: string): Locator =>
  address(scope, title).getByRole('textbox', { name, exact: true });
