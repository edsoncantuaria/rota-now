import { eq, inArray } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import {
  alerts,
  businesses,
  chatMessages,
  companySettings,
  courierTrackPoints,
  courierAudit,
  couriers,
  deliveryWindows,
  driverDetours,
  gpsSignals,
  idempotencyMutations,
  occurrences,
  orderEvents,
  orders,
  passwordResets,
  payments,
  pods,
  positions,
  riskAudit,
  riskEvents,
  riskZones,
  routePlanStops,
  routePlans,
  sessions,
  stores,
  users,
  webhookDeliveries,
  webhookEndpoints,
} from '../db/schema';
import { verifyPassword } from '../lib/crypto';
import { labelBranding } from './branding';

/** Everything the business typed or generated, without any secret or hash. */
export async function exportAccount(db: AppDb, businessId: string, now: number) {
  const mine = <T extends { businessId: typeof orders.businessId }>(table: T) =>
    eq(table.businessId, businessId);
  const business = await db.select().from(businesses).where(eq(businesses.id, businessId)).get();
  const orderRows = await db.select().from(orders).where(mine(orders)).all();
  const events = await db
    .select({
      order: orders.number,
      type: orderEvents.type,
      at: orderEvents.at,
      detail: orderEvents.detail,
    })
    .from(orderEvents)
    .innerJoin(orders, eq(orders.id, orderEvents.orderId))
    .where(mine(orders))
    .all();
  const trail = await db
    .select({
      order: orders.number,
      lat: positions.lat,
      lng: positions.lng,
      at: positions.at,
    })
    .from(positions)
    .innerJoin(orders, eq(orders.id, positions.orderId))
    .where(mine(orders))
    .all();
  const charges = await db
    .select({
      order: payments.orderId,
      kind: payments.kind,
      provider: payments.provider,
      status: payments.status,
      method: payments.method,
      installments: payments.installments,
      amountCents: payments.amountCents,
      currency: payments.currency,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .where(eq(payments.businessId, businessId))
    .all();
  const team = await db
    .select({
      name: couriers.name,
      phone: couriers.phone,
      vehicle: couriers.vehicle,
      state: couriers.state,
      consentedAt: couriers.consentedAt,
      deviceName: couriers.deviceName,
      lastAccessAt: couriers.lastAccessAt,
    })
    .from(couriers)
    .where(eq(couriers.businessId, businessId))
    .all();
  const accounts = await db
    .select({ name: users.name, email: users.email, createdAt: users.createdAt })
    .from(users)
    .where(eq(users.businessId, businessId))
    .all();
  const detours = await db
    .select({
      category: driverDetours.category,
      reason: driverDetours.reason,
      note: driverDetours.note,
      lat: driverDetours.lat,
      lng: driverDetours.lng,
      at: driverDetours.reportedAt,
    })
    .from(driverDetours)
    .where(eq(driverDetours.businessId, businessId))
    .all();
  const riskZoneRows = await db
    .select({ name: riskZones.name, geometry: riskZones.geom })
    .from(riskZones)
    .where(eq(riskZones.businessId, businessId))
    .all();
  const branding = await labelBranding(db, businessId);
  const gps = await db.select().from(gpsSignals).where(eq(gpsSignals.businessId, businessId)).all();
  return {
    gpsSignals: gps,
    courierAudit: await db
      .select({
        courierId: courierAudit.courierId,
        action: courierAudit.action,
        actorName: courierAudit.actorName,
        at: courierAudit.at,
        detail: courierAudit.detail,
      })
      .from(courierAudit)
      .where(eq(courierAudit.businessId, businessId))
      .all(),
    labelBranding: {
      companyName: branding.companyName,
      includeLogo: branding.includeLogo,
      logo: branding.logo?.dataUrl ?? null,
    },
    detours,
    riskZones: riskZoneRows,
    exportedAt: new Date(now).toISOString(),
    business: business?.name ?? '',
    users: accounts,
    couriers: team,
    orders: orderRows.map(
      ({ codeHash: _hash, recipientCode: _code, businessId: _business, ...order }) => order,
    ),
    events,
    positions: trail,
    payments: charges,
  };
}

/** Erases one business and everything that belongs to it (children before parents). */
export async function deleteBusinessData(db: AppDb, businessId: string): Promise<void> {
  const orderIds = db
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.businessId, businessId));
  const userIds = db.select({ id: users.id }).from(users).where(eq(users.businessId, businessId));
  // Children first: the foreign keys are enforced.
  await db.batch([
    db.delete(positions).where(inArray(positions.orderId, orderIds)),
    db.delete(courierTrackPoints).where(eq(courierTrackPoints.businessId, businessId)),
    db.delete(pods).where(eq(pods.businessId, businessId)),
    db.delete(occurrences).where(eq(occurrences.businessId, businessId)),
    db.delete(chatMessages).where(eq(chatMessages.businessId, businessId)),
    db.delete(alerts).where(eq(alerts.businessId, businessId)),
    db.delete(routePlanStops).where(eq(routePlanStops.businessId, businessId)),
    db.delete(routePlans).where(eq(routePlans.businessId, businessId)),
    db.delete(idempotencyMutations).where(eq(idempotencyMutations.businessId, businessId)),
    db.delete(orderEvents).where(inArray(orderEvents.orderId, orderIds)),
    db.delete(payments).where(eq(payments.businessId, businessId)),
    db.delete(orders).where(eq(orders.businessId, businessId)),
    db.delete(gpsSignals).where(eq(gpsSignals.businessId, businessId)),
    db.delete(courierAudit).where(eq(courierAudit.businessId, businessId)),
    db.delete(couriers).where(eq(couriers.businessId, businessId)),
    db.delete(deliveryWindows).where(eq(deliveryWindows.businessId, businessId)),
    db.delete(stores).where(eq(stores.businessId, businessId)),
    db.delete(sessions).where(inArray(sessions.userId, userIds)),
    db.delete(passwordResets).where(inArray(passwordResets.userId, userIds)),
    db.delete(users).where(eq(users.businessId, businessId)),
    db.delete(driverDetours).where(eq(driverDetours.businessId, businessId)),
    db.delete(riskEvents).where(eq(riskEvents.businessId, businessId)),
    db.delete(riskZones).where(eq(riskZones.businessId, businessId)),
    db.delete(webhookDeliveries).where(eq(webhookDeliveries.businessId, businessId)),
    db.delete(webhookEndpoints).where(eq(webhookEndpoints.businessId, businessId)),
    db.delete(companySettings).where(eq(companySettings.businessId, businessId)),
    db.delete(businesses).where(eq(businesses.id, businessId)),
    // Audit rows are immutable while the business exists, so they go after it.
    db.delete(riskAudit).where(eq(riskAudit.businessId, businessId)),
  ]);
}

/** Erases the business and all of its data. Needs the signed-in user's password again. */
export async function deleteAccount(
  db: AppDb,
  user: { userId: string; businessId: string },
  password: string,
): Promise<'ok' | 'invalid_credentials'> {
  const row = await db.select().from(users).where(eq(users.id, user.userId)).get();
  if (!row || !(await verifyPassword(password, row.passwordHash))) return 'invalid_credentials';
  await deleteBusinessData(db, user.businessId);
  return 'ok';
}
