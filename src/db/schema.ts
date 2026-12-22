import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const businesses = sqliteTable('businesses', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  nextOrderNumber: integer('next_order_number').notNull().default(2041),
  /** inactive | active | past_due, driven by the subscription webhook. */
  subscriptionState: text('subscription_state').notNull().default('inactive'),
  subscriptionPaidUntil: integer('subscription_paid_until'),
  createdAt: integer('created_at').notNull(),
});

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id),
    email: text('email').notNull(),
    name: text('name').notNull(),
    passwordHash: text('password_hash').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [uniqueIndex('users_email_uq').on(t.email)],
);

export const sessions = sqliteTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id),
  expiresAt: integer('expires_at').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const passwordResets = sqliteTable('password_resets', {
  tokenHash: text('token_hash').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id),
  expiresAt: integer('expires_at').notNull(),
  usedAt: integer('used_at'),
});

/** Fixed-window counters for the sensitive routes (login, register, reset, enrolment, positions). */
export const rateLimits = sqliteTable('rate_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull(),
  windowStart: integer('window_start').notNull(),
});

export const stores = sqliteTable('stores', {
  id: text('id').primaryKey(),
  businessId: text('business_id')
    .notNull()
    .references(() => businesses.id),
  name: text('name').notNull(),
  lat: real('lat').notNull(),
  lng: real('lng').notNull(),
});

export const couriers = sqliteTable(
  'couriers',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id),
    name: text('name').notNull(),
    phone: text('phone').notNull().default(''),
    vehicle: text('vehicle').notNull(),
    /** invited → active (after enrolment + consent) → removed. */
    state: text('state').notNull().default('invited'),
    sharing: integer('sharing', { mode: 'boolean' }).notNull().default(true),
    sharingChangedAt: integer('sharing_changed_at'),
    inviteHash: text('invite_hash'),
    inviteExpiresAt: integer('invite_expires_at'),
    deviceTokenHash: text('device_token_hash'),
    consentVersion: text('consent_version'),
    consentedAt: integer('consented_at'),
    /** Courier photo, base64, type sniffed from the bytes at upload (src/lib/photo.ts). */
    photoData: text('photo_data'),
    photoType: text('photo_type'),
    photoUpdatedAt: integer('photo_updated_at'),
    battery: integer('battery'),
    lastSeenAt: integer('last_seen_at'),
    lastLat: real('last_lat'),
    lastLng: real('last_lng'),
    createdAt: integer('created_at').notNull(),
    removedAt: integer('removed_at'),
  },
  (t) => [
    index('couriers_business_idx').on(t.businessId),
    uniqueIndex('couriers_invite_uq').on(t.inviteHash),
    uniqueIndex('couriers_device_uq').on(t.deviceTokenHash),
  ],
);

export const orders = sqliteTable(
  'orders',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id),
    number: integer('number').notNull(),
    customer: text('customer').notNull(),
    customerPhone: text('customer_phone').notNull().default(''),
    address: text('address').notNull(),
    region: text('region').notNull(),
    note: text('note').notNull().default(''),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    destLat: real('dest_lat').notNull(),
    destLng: real('dest_lng').notNull(),
    /** pending | assigned | picked_up | delivered | canceled. "late" is derived, never stored. */
    status: text('status').notNull().default('pending'),
    courierId: text('courier_id').references(() => couriers.id),
    codeHash: text('code_hash').notNull(),
    codeAttempts: integer('code_attempts').notNull().default(0),
    dueAt: integer('due_at').notNull(),
    createdAt: integer('created_at').notNull(),
    assignedAt: integer('assigned_at'),
    pickedUpAt: integer('picked_up_at'),
    deliveredAt: integer('delivered_at'),
    canceledAt: integer('canceled_at'),
    receivedBy: text('received_by').notNull().default(''),
    distanceM: integer('distance_m'),
  },
  (t) => [
    uniqueIndex('orders_number_uq').on(t.businessId, t.number),
    index('orders_business_status_idx').on(t.businessId, t.status),
    index('orders_courier_idx').on(t.courierId),
  ],
);

export const orderEvents = sqliteTable(
  'order_events',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id),
    type: text('type').notNull(),
    at: integer('at').notNull(),
    courierId: text('courier_id'),
    detail: text('detail').notNull().default(''),
  },
  (t) => [index('order_events_order_idx').on(t.orderId, t.at)],
);

export const positions = sqliteTable(
  'positions',
  {
    courierId: text('courier_id')
      .notNull()
      .references(() => couriers.id),
    /** Client-generated id: re-sending the same point is a no-op (offline queue flush). */
    pointId: text('point_id').notNull(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id),
    lat: real('lat').notNull(),
    lng: real('lng').notNull(),
    accuracy: real('accuracy'),
    at: integer('at').notNull(),
    receivedAt: integer('received_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.courierId, t.pointId] }),
    index('positions_order_idx').on(t.orderId, t.at),
  ],
);

/**
 * One charge attempt at the payment provider. A delivery can be paid in parts: every
 * approved row counts towards the fee, and the provider webhook moves rows forward.
 */
export const payments = sqliteTable(
  'payments',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id),
    /** null for the subscription charge, which belongs to the business, not to an order. */
    orderId: text('order_id').references(() => orders.id),
    /** delivery (the per-order fee) | subscription (monthly). */
    kind: text('kind').notNull().default('delivery'),
    provider: text('provider').notNull(),
    /** id of the charge object at the provider (preference, checkout session, preapproval). */
    providerRef: text('provider_ref').notNull().default(''),
    /** pending | approved | rejected | canceled | refunded. */
    status: text('status').notNull().default('pending'),
    /** pix | card | unknown — the provider reports it on the webhook. */
    method: text('method').notNull().default('unknown'),
    installments: integer('installments').notNull().default(1),
    amountCents: integer('amount_cents').notNull(),
    currency: text('currency').notNull().default('BRL'),
    /** Hosted checkout page for card charges (the customer pays there). */
    checkoutUrl: text('checkout_url'),
    /** Copy-and-paste Pix string for direct Pix charges. */
    pixCode: text('pix_code'),
    /** Payment id the provider reported on the webhook (audit trail, idempotent updates). */
    providerPaymentId: text('provider_payment_id'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    index('payments_business_idx').on(t.businessId, t.createdAt),
    index('payments_order_idx').on(t.orderId),
    index('payments_provider_ref_idx').on(t.provider, t.providerRef),
  ],
);
