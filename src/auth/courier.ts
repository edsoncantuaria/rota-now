import { createMiddleware } from 'hono/factory';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { courierByToken } from '../services/couriers';

/** Courier endpoints authenticate with the device token the app received at enrolment (Bearer). */
export const requireCourier = createMiddleware<AppBindings>(async (c, next) => {
  const header = c.req.header('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const courier = token ? await courierByToken(getDb(c.env.DB), token) : null;
  if (!courier) return c.json({ error: 'unauthenticated' }, 401);
  c.set('courier', { courierId: courier.id, businessId: courier.businessId });
  return next();
});
