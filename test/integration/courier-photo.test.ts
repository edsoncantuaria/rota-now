import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/index';
import { PHOTO_MAX_BYTES } from '../../src/lib/photo';
import { ORIGIN, call, createTestApp, newCourier, signUp, type TestApp } from '../helpers/app';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.dispose());

const put = (id: string, cookie: string, bytes: Uint8Array, type = 'image/png') =>
  app.request(
    `${ORIGIN}/api/couriers/${id}/photo`,
    { method: 'PUT', headers: { cookie, 'content-type': type }, body: bytes.buffer as ArrayBuffer },
    t.env,
  );

describe('courier photo', () => {
  it('accepts by magic bytes, serves it back, replaces and removes', async () => {
    const account = await signUp(t);
    const courier = await newCourier(t, account);

    // Declared type lies; the bytes decide.
    const saved = await put(courier.id, account.cookie, PNG, 'image/jpeg');
    expect(saved.status).toBe(200);
    const { photoUrl } = (await saved.json()) as { photoUrl: string };
    expect(photoUrl).toContain(`/api/couriers/${courier.id}/photo?v=`);

    const list = await call(t, 'GET', '/api/couriers', { cookie: account.cookie });
    const dto = (list.json as unknown as { couriers: { photoUrl: string | null }[] }).couriers[0];
    expect(dto?.photoUrl).toBe(photoUrl);

    const served = await app.request(
      ORIGIN + photoUrl,
      { headers: { cookie: account.cookie } },
      t.env,
    );
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG);

    const replaced = await put(courier.id, account.cookie, JPEG);
    expect(replaced.status).toBe(200);
    const servedJpeg = await app.request(
      `${ORIGIN}/api/couriers/${courier.id}/photo`,
      { headers: { cookie: account.cookie } },
      t.env,
    );
    expect(servedJpeg.headers.get('content-type')).toBe('image/jpeg');

    const removed = await call(t, 'DELETE', `/api/couriers/${courier.id}/photo`, {
      cookie: account.cookie,
    });
    expect(removed.status).toBe(200);
    const gone = await app.request(
      `${ORIGIN}/api/couriers/${courier.id}/photo`,
      { headers: { cookie: account.cookie } },
      t.env,
    );
    expect(gone.status).toBe(404);
  });

  it('rejects non-image bytes and oversize uploads', async () => {
    const account = await signUp(t);
    const courier = await newCourier(t, account);
    const fake = await put(courier.id, account.cookie, new TextEncoder().encode('<svg onload=1>'));
    expect(fake.status).toBe(415);
    const big = new Uint8Array(PHOTO_MAX_BYTES + 1);
    big.set(PNG);
    expect((await put(courier.id, account.cookie, big)).status).toBe(413);
  });

  it('hides the photo from another business', async () => {
    const account = await signUp(t);
    const other = await signUp(t);
    const courier = await newCourier(t, account);
    await put(courier.id, account.cookie, PNG);
    const served = await app.request(
      `${ORIGIN}/api/couriers/${courier.id}/photo`,
      { headers: { cookie: other.cookie } },
      t.env,
    );
    expect(served.status).toBe(404);
    expect((await put(courier.id, other.cookie, PNG)).status).toBe(404);
  });
});
