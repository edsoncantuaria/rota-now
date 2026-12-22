import { createMiddleware } from 'hono/factory';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { authorizeDevice } from '../services/courier-access';

/**
 * Courier endpoints authenticate with the device token the app received at enrolment (Bearer),
 * sent with the installation id it was issued to. Revocation applies on the very next call.
 */
export const requireCourier = createMiddleware<AppBindings>(async (c, next) => {
  const header = c.req.header('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const device = c.req.header('x-device-id') ?? '';
  const access = await authorizeDevice(getDb(c.env), token, device, Date.now());
  if ('error' in access) return c.json({ error: access.error }, access.status);
  c.set('courier', access);
  return next();
});
