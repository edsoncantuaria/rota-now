import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, createTestApp, newOrder, signUp, type Account, type TestApp } from '../helpers/app';

const PATH = '/api/settings/label-branding';
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGPgqo7CihiGlgQAtQM3wdsRl0kAAAAASUVORK5CYII=';
const LOGO = {
  logoDataUrl: PNG,
  logoZpl100x150: '^GFA,4,4,2,FFFF8001',
  logoZpl100x50: '^GFA,2,2,1,FF81',
};

interface Branding {
  companyName: string;
  includeLogo: boolean;
  logo: { dataUrl: string; '100x150': { width: number; height: number } } | null;
}

let t: TestApp;
let a: Account;
let b: Account;
let order = '';
let plain = '';

const put = (cookie: string, body: unknown) => call(t, 'PUT', PATH, { cookie, body });
const read = async (cookie: string) =>
  ((await call(t, 'GET', PATH, { cookie })).json as unknown as { branding: Branding }).branding;
const zpl = async (account: Account, id: string, query = '') =>
  (await call(t, 'GET', `/api/orders/${id}/label.zpl${query}`, { cookie: account.cookie })).text;

async function member(role: string) {
  const email = `${role}@brand.example.com`;
  const password = 'a-good-password';
  await call(t, 'POST', '/api/team', {
    cookie: a.cookie,
    body: { name: `The ${role}`, role, email, password },
  });
  return (await call(t, 'POST', '/api/auth/login', { body: { email, password }, ip: '10.9.0.1' }))
    .cookie;
}

beforeAll(async () => {
  t = await createTestApp({ OSRM_BASE_URL: 'http://127.0.0.1:1' });
  a = await signUp(t);
  b = await signUp(t);
  order = (await newOrder(t, a)).id;
  plain = await zpl(a, order);
});
afterAll(() => t.dispose());

describe('label branding', () => {
  it('starts empty and needs a session', async () => {
    expect(await read(a.cookie)).toEqual({ companyName: '', includeLogo: true, logo: null });
    expect((await call(t, 'GET', PATH)).status).toBe(401);
    expect((await put('', { includeLogo: false })).status).toBe(401);
    expect((await call(t, 'DELETE', PATH)).status).toBe(401);
  });

  it('refuses anything but validated graphics and images', async () => {
    for (const body of [
      { ...LOGO, logoZpl100x150: `${LOGO.logoZpl100x150}^XZ^XA` },
      { ...LOGO, logoZpl100x50: '^FO0,0^GFA,2,2,1,FF81' },
      { ...LOGO, logoZpl100x50: '^GFA,2,2,1,ff81' },
      { ...LOGO, logoZpl100x150: '^GFA,9,9,2,FFFF8001' },
      { ...LOGO, logoDataUrl: 'data:image/svg+xml;base64,PHN2Zy8+' },
      { ...LOGO, logoDataUrl: `data:image/png;base64,${'A'.repeat(160 * 1024)}` },
      { logoZpl100x150: LOGO.logoZpl100x150 },
    ]) {
      const res = await put(a.cookie, body);
      expect(res.status, res.text).toBe(400);
    }
    expect((await read(a.cookie)).logo).toBeNull();
  });

  it('stores the logo and prints it on every label route of that business only', async () => {
    expect((await put(a.cookie, LOGO)).status).toBe(200);
    expect((await read(a.cookie)).logo?.['100x150']).toMatchObject({ width: 16, height: 2 });
    expect(await zpl(a, order)).toContain(`${LOGO.logoZpl100x150}^FS`);
    expect(await zpl(a, order, '?size=100x50')).toContain(`${LOGO.logoZpl100x50}^FS`);
    expect(await zpl(a, order, '?includeLogo=false')).toBe(plain);

    const json = await call(t, 'GET', `/api/orders/${order}/label`, { cookie: a.cookie });
    expect(json.text).toContain('"type":"graphic"');
    const batch = (path: string, body: object) =>
      call(t, 'POST', path, { cookie: a.cookie, body: { orderIds: [order], ...body } });
    expect((await batch('/api/labels/batch.zpl', {})).text).toContain('^GFA');
    expect((await batch('/api/labels/batch', {})).text).toContain('^GFA');
    expect((await batch('/api/labels/batch.zpl', { includeLogo: false })).text).toBe(plain);

    expect(await read(b.cookie)).toMatchObject({ logo: null });
    const other = (await newOrder(t, b)).id;
    expect(await zpl(b, other)).not.toContain('^GFA');
    // Another business changing or removing its own branding leaves this one alone.
    await put(b.cookie, { companyName: 'Other Co' });
    await call(t, 'DELETE', PATH, { cookie: b.cookie });
    expect((await read(a.cookie)).logo).not.toBeNull();
    expect(await zpl(a, order)).not.toContain('Other Co');
  });

  it('keeps the preference and the name, changing only what is sent', async () => {
    await put(a.cookie, { includeLogo: false });
    expect(await zpl(a, order)).toBe(plain);
    expect(await zpl(a, order, '?includeLogo=true')).toContain('^GFA');
    await put(a.cookie, { companyName: 'Serra Azul' });
    expect(await read(a.cookie)).toMatchObject({ companyName: 'Serra Azul', includeLogo: false });
    expect(await zpl(a, order)).toContain('^FDSerra Azul^FS');
  });

  it('lets admins and dispatchers change it, and viewers only read it', async () => {
    const viewer = await member('viewer');
    expect((await put(viewer, { includeLogo: true })).status).toBe(403);
    expect((await call(t, 'DELETE', PATH, { cookie: viewer })).status).toBe(403);
    expect((await read(viewer)).companyName).toBe('Serra Azul');
    expect(await zpl({ ...a, cookie: viewer }, order)).toContain('Serra Azul');
    const dispatcher = await member('dispatcher');
    expect((await put(dispatcher, { includeLogo: true })).status).toBe(200);
  });

  it('goes back to the standard header when removed', async () => {
    const res = await call(t, 'DELETE', PATH, { cookie: a.cookie });
    expect(res.status).toBe(200);
    expect(await read(a.cookie)).toEqual({ companyName: '', includeLogo: true, logo: null });
    expect(await zpl(a, order)).toBe(plain);
  });

  it('leaves with the account and is part of its export', async () => {
    await put(a.cookie, LOGO);
    const file = await call(t, 'GET', '/api/account/export', { cookie: a.cookie });
    expect(file.text).toContain(PNG);
    const gone = await call(t, 'POST', '/api/account/delete', {
      cookie: a.cookie,
      body: { password: 'a-good-password' },
    });
    expect(gone.status, gone.text).toBe(200);
    const left = await t.db.prepare('SELECT COUNT(*) AS n FROM company_settings').first('n');
    expect(left).toBe(0);
  });
});
