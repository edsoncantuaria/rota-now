import { expect, type Page, type TestInfo } from '@playwright/test';
import { randomBytes, randomInt } from 'node:crypto';
import { PORT } from '../playwright.config';

export const DEMO = { email: 'demo@rodek.test', password: 'demo-rodek-2026' };

/** Collects console errors and any request that leaves the local server. `allow` lists extra origins (local doubles). */
export function watch(page: Page, info: TestInfo, allow: string[] = []) {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => {
    // Failed API calls are expected in the validation paths and are asserted on screen.
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource'))
      problems.push(m.text());
  });
  page.on('request', (r) => {
    const url = r.url();
    if (!url.startsWith(info.project.use.baseURL ?? '') && !/^(data|blob):/.test(url))
      if (!allow.some((origin) => url.startsWith(origin)))
        problems.push(`external request: ${url}`);
  });
  return () => expect(problems).toEqual([]);
}

export async function signIn(page: Page): Promise<void> {
  await page.goto('/entrar.html');
  await page.locator('#e-mail').fill(DEMO.email);
  await page.locator('#e-senha').fill(DEMO.password);
  await page.getByRole('button', { name: 'Entrar no painel' }).click();
  await page.waitForURL('**/painel*');
}

let counter = 0;

/** A registered business on the local Worker, with the session cookie ready for the browser. */
export async function registerBusiness(page: Page): Promise<{ cookie: string; email: string }> {
  counter += 1;
  const email = `e2e${counter}-${randomBytes(3).toString('hex')}@example.com`;
  const res = await page.request.post('/api/auth/register', {
    headers: {
      'cf-connecting-ip': `10.${randomInt(1, 250)}.${randomInt(1, 250)}.${randomInt(1, 250)}`,
    },
    data: { business: `Operação ${counter}`, name: 'Dona E2E', email, password: 'senha-e2e-123' },
  });
  const raw = res.headers()['set-cookie'] ?? '';
  expect(res.status(), raw).toBe(201);
  const cookie = raw.split(';')[0] ?? '';
  const value = cookie.replace(/^rotanow_session=/, '');
  await page
    .context()
    .addCookies([{ name: 'rotanow_session', value, url: `http://127.0.0.1:${PORT}` }]);
  return { cookie, email };
}

export async function openBoard(page: Page): Promise<void> {
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/orders') && r.ok()),
    page.goto('/painel.html'),
  ]);
  await page.waitForURL('**/painel*');
}

/** Creates a courier invite without consuming it (for UI enrollment tests). */
export async function createCourier(
  page: Page,
  cookie: string,
  name = 'Maria Enrolada',
): Promise<{ id: string; invite: string }> {
  const created = await page.request.post('/api/couriers', {
    headers: { cookie },
    data: { name, phone: '21977776666', vehicle: 'moto' },
  });
  expect(created.status()).toBe(201);
  return (await created.json()) as { id: string; invite: string };
}

/** Creates and enrolls a courier through the API; returns the invite and the device token. */
export async function inviteCourier(
  page: Page,
  cookie: string,
  name = 'Maria Enrolada',
): Promise<{ invite: string; token: string; id: string }> {
  const { id, invite } = await createCourier(page, cookie, name);
  const enrolled = await page.request.post('/api/courier/enroll', {
    data: { invite, consent: true, consentVersion: '1' },
  });
  expect(enrolled.status()).toBe(201);
  const { token } = (await enrolled.json()) as { token: string };
  return { id, invite, token };
}
