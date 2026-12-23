import { lt } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import {
  courierTrackPoints,
  couriers,
  driverDetours,
  idempotencyMutations,
  passwordResets,
  positions,
  rateLimits,
  riskEvents,
  sessions,
  webhookDeliveries,
} from '../db/schema';
import { DAY } from '../lib/time';
import { expiredChat } from '../services/chat';
import { purgeGeocodeCache } from '../services/geocode-cache';

export const DEFAULT_RETENTION_DAYS = 90;

/** Days a recorded route is kept; anything that is not a positive whole number means the default. */
export function retentionDays(value: string | undefined): number {
  const days = Number(value);
  return Number.isInteger(days) && days > 0 ? days : DEFAULT_RETENTION_DAYS;
}

/** The "last seen" pin is also a position, so it expires with the routes and when a device leaves. */
export const NO_POSITION = {
  lastLat: null,
  lastLng: null,
  lastSeenAt: null,
  lastSpeedMps: null,
  lastHeading: null,
} as const;

/** Daily clean-up: old chat and routes, expired sessions and reset links, stale rate-limit counters. */
export async function purge(db: AppDb, days: number, now: number): Promise<void> {
  await db.batch([
    db.delete(positions).where(lt(positions.at, now - days * DAY)),
    db.delete(courierTrackPoints).where(lt(courierTrackPoints.at, now - days * DAY)),
    db.delete(idempotencyMutations).where(lt(idempotencyMutations.createdAt, now - 7 * DAY)),
    db
      .update(couriers)
      .set(NO_POSITION)
      .where(lt(couriers.lastSeenAt, now - days * DAY)),
    // A detour is a position too; expired events stay a month for review.
    db.delete(driverDetours).where(lt(driverDetours.reportedAt, now - days * DAY)),
    db.delete(riskEvents).where(lt(riskEvents.expiresAt, now - 30 * DAY)),
    db.delete(webhookDeliveries).where(lt(webhookDeliveries.createdAt, now - 30 * DAY)),
    db.delete(sessions).where(lt(sessions.expiresAt, now)),
    db.delete(passwordResets).where(lt(passwordResets.expiresAt, now)),
    db.delete(rateLimits).where(lt(rateLimits.windowStart, now - DAY)),
    purgeGeocodeCache(db, now),
    // Chat has its own, shorter window than positions.
    ...expiredChat(db, now),
  ]);
}
