/* Captures docs/prints from a running, freshly seeded instance, with the real map and streets.
 *   npm run db:migrate:local && npm run seed:demo && npm run dev   (terminal 1)
 *   npm run screenshots                                            (terminal 2)
 * The route comparison uses whatever engine the server has (GRAPHHOPPER_URL, VALHALLA_BASE_URL
 * or the light OSRM mode). The demo events it shows are labelled as demo data on screen.      */
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium, type Browser, type Page } from '@playwright/test';
import { DEMO_EMAIL, DEMO_INVITE, DEMO_PASSWORD } from '../src/seed/demo';
import { DEMO_POD_PHOTO } from '../src/seed/pod-photo';

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:8861';
const OUT = 'docs/prints';
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

async function settle(page: Page, ms = 3500): Promise<void> {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(ms);
}

async function shot(page: Page, name: string): Promise<void> {
  await settle(page);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  process.stdout.write(`${name}.png\n`);
}

async function open(browser: Browser, viewport = DESKTOP): Promise<Page> {
  const context = await browser.newContext({ baseURL: BASE, viewport, locale: 'en-US' });
  return context.newPage();
}

async function send<T>(page: Page, path: string, data: unknown, token?: string): Promise<T> {
  const headers: Record<string, string> = token
    ? { authorization: `Bearer ${token}`, 'x-device-id': 'screenshot-phone' }
    : {};
  const res = await page.request.post(path, { data, headers });
  if (!res.ok()) throw new Error(`${path}: ${res.status()} ${await res.text()}`);
  return (await res.json()) as T;
}

/** A delivery finished by a real courier enrolment, with chat and complete proof. */
async function deliveredWithChat(page: Page): Promise<string> {
  const { token } = await send<{ token: string }>(page, '/api/courier/enroll', {
    invite: DEMO_INVITE,
    consent: true,
    consentVersion: '1',
    deviceId: 'screenshot-phone',
  });
  const at = { lat: -22.9312, lng: -43.1779 };
  const point = { id: crypto.randomUUID(), ...at, accuracy: 6, at: Date.now() };
  await send(page, '/api/courier/positions', { points: [point], battery: 84 }, token);
  const { couriers } = (await (await page.request.get('/api/couriers')).json()) as {
    couriers: { id: string; name: string }[];
  };
  const { stores } = (await (await page.request.get('/api/stores')).json()) as {
    stores: { id: string }[];
  };
  const { order, deliveryCode } = await send<{ order: { id: string }; deliveryCode: string }>(
    page,
    '/api/orders',
    {
      customer: 'Marina Duarte',
      customerPhone: '21988887777',
      address: 'R. do Catete, 310, Catete, Rio de Janeiro',
      region: 'largo',
      storeId: stores[0]!.id,
      note: 'Delivery at dock 2, gate on the left.',
      destLat: at.lat,
      destLng: at.lng,
    },
  );
  const courierId = couriers.find((c) => c.name === 'Rui Camargo')!.id;
  await send(page, `/api/orders/${order.id}/assign`, { courierId, expectedCourierId: null });
  const chat = `/api/courier/orders/${order.id}/messages`;
  for (const step of ['en-route-pickup', 'pickup', 'en-route-dropoff'])
    await send(page, `/api/courier/orders/${order.id}/${step}`, {}, token);
  await send(page, `/api/orders/${order.id}/messages`, {
    body: 'Dock 2, the gate is on the left.',
  });
  await send(page, chat, { body: 'At the gate with the load.' }, token);
  await send(page, `/api/courier/orders/${order.id}/arrive`, {}, token);
  const signature = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="220" height="80"><path d="M10 58C30 10 46 76 66 40S96 14 104 46s28 26 40-4 24-20 30 6 22 8 34-14" fill="none" stroke="#11161c" stroke-width="2.6" stroke-linecap="round"/></svg>',
  ).toString('base64');
  await send(
    page,
    `/api/courier/orders/${order.id}/pod`,
    {
      pin: deliveryCode,
      receivedBy: 'Marina Duarte',
      photo: `data:image/jpeg;base64,${DEMO_POD_PHOTO}`,
      signature: `data:image/svg+xml;base64,${signature}`,
      ...at,
    },
    token,
  );
  return 'Marina Duarte';
}

async function palette(page: Page, query: string): Promise<void> {
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill(query);
  await page
    .getByRole('option', { name: new RegExp(query) })
    .first()
    .click();
}

async function desktopShots(browser: Browser): Promise<string> {
  const page = await open(browser);
  await page.goto('/');
  await shot(page, '01-landing');

  await page.goto('/login');
  await send(page, '/api/auth/login', { email: DEMO_EMAIL, password: DEMO_PASSWORD });
  const customer = await deliveredWithChat(page);
  await send(page, '/api/alerts/scan', {});
  await page.goto('/app');
  await shot(page, '02-dispatch-map-light');

  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Switch light and dark theme' }).click();
  await page.keyboard.press('Escape');
  await page
    .getByRole('heading', { level: 1 })
    .click({ force: true })
    .catch(() => undefined);
  await page.reload();
  await shot(page, '03-dispatch-map-dark');
  await page.evaluate(() => localStorage.setItem('rotanow.theme', 'light'));
  await page.reload();
  await settle(page, 1500);

  await palette(page, customer);
  await page.getByTestId('chat').evaluate((node) => node.scrollIntoView({ block: 'end' }));
  await shot(page, '04-order-pod-chat');

  await palette(page, 'Marta Quintela');
  await page.getByRole('button', { name: 'Generate pairing code' }).click();
  await shot(page, '05-qr-pairing');

  await page.goto('/app');
  await settle(page, 1500);
  await page.getByRole('button', { name: 'Optimize routes' }).click();
  await page.getByTestId('plan-totals').waitFor();
  await page
    .getByTestId('plan-totals')
    .evaluate((node) => node.closest('section')!.scrollIntoView({ block: 'start' }));
  await shot(page, '07-route-planner');

  await riskShots(page);

  const { orders } = (await (await page.request.get('/api/orders')).json()) as {
    orders: { customer: string; trackPath: string }[];
  };
  const trackPath = orders.find((o) => o.customer === 'Helena Moura')!.trackPath;
  await page.context().close();
  return trackPath;
}

/** A load whose direct street crosses a worse area than the alternative, then its label. */
async function riskShots(page: Page): Promise<void> {
  await page.goto('/app');
  await settle(page, 1500);
  await palette(page, 'Luciana Ferraz');
  await page.getByTestId('compare-routes').click();
  const compare = page.getByTestId('route-compare');
  await compare.getByRole('table').waitFor();
  await compare.evaluate((node) => node.closest('section')!.scrollIntoView({ block: 'start' }));
  await shot(page, 'risk-routes');
  await page.getByTestId('open-label').click();
  await page.getByTestId('label-barcode').first().waitFor();
  await shot(page, 'zebra-label');
  await page.keyboard.press('Escape');
}

async function phoneShots(browser: Browser, trackPath: string): Promise<void> {
  const page = await open(browser, PHONE);
  await page.goto(trackPath);
  await shot(page, '06-public-tracking-mobile');
  await page.goto('/login');
  await send(page, '/api/auth/login', { email: DEMO_EMAIL, password: DEMO_PASSWORD });
  await page.goto('/app');
  await shot(page, '08-dispatch-mobile');
  await page.context().close();
}

/** The share image of the site is the light Command Center at 1200×630. */
async function shareImage(browser: Browser): Promise<void> {
  const page = await open(browser, { width: 1200, height: 630 });
  const data = readFileSync(`${OUT}/02-dispatch-map-light.png`).toString('base64');
  await page.setContent(
    `<body style="margin:0"><img src="data:image/png;base64,${data}" style="width:1200px;height:630px;object-fit:cover;object-position:top"></body>`,
  );
  await page.screenshot({ path: 'web/public/og.png' });
  await page.context().close();
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  await phoneShots(browser, await desktopShots(browser));
  await shareImage(browser);
} finally {
  await browser.close();
}
