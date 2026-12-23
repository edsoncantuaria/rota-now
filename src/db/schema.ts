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
  geofenceRadiusM: integer('geofence_radius_m').notNull().default(80),
  timezone: text('timezone').notNull().default('America/Sao_Paulo'),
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
    /** admin | dispatcher | viewer. */
    role: text('role').notNull().default('admin'),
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

/** Pieces behind the composed address text (src/domain/address-fields.ts). */
const addressColumns = () => ({
  cep: text('cep').notNull().default(''),
  street: text('street').notNull().default(''),
  houseNumber: text('house_number').notNull().default(''),
  complement: text('complement').notNull().default(''),
  district: text('district').notNull().default(''),
  city: text('city').notNull().default(''),
  uf: text('uf').notNull().default(''),
  reference: text('reference').notNull().default(''),
});

export const stores = sqliteTable('stores', {
  ...addressColumns(),
  id: text('id').primaryKey(),
  businessId: text('business_id')
    .notNull()
    .references(() => businesses.id),
  name: text('name').notNull(),
  lat: real('lat').notNull(),
  lng: real('lng').notNull(),
  address: text('address').notNull().default(''),
  active: integer('active').notNull().default(1),
  /** store | depot | fixed are registered places; adhoc is a one-off pickup typed on a delivery. */
  kind: text('kind').notNull().default('store'),
  /** starter (created with the account) | user. */
  origin: text('origin').notNull().default('user'),
});

export const deliveryWindows = sqliteTable(
  'delivery_windows',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    weekday: integer('weekday').notNull(),
    startMinute: integer('start_minute').notNull(),
    endMinute: integer('end_minute').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('delivery_windows_store_idx').on(t.storeId, t.weekday)],
);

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
    /** Declared load limits of the vehicle; null = no limit. */
    capacityKg: real('capacity_kg'),
    capacityM3: real('capacity_m3'),
    /**
     * invited → active (after enrolment + consent) → removed. The company can also move it to
     * suspended or revoked; a code redeemed on another phone waits as pending until approved.
     */
    state: text('state').notNull().default('invited'),
    sharing: integer('sharing', { mode: 'boolean' }).notNull().default(true),
    sharingChangedAt: integer('sharing_changed_at'),
    inviteHash: text('invite_hash'),
    inviteExpiresAt: integer('invite_expires_at'),
    deviceTokenHash: text('device_token_hash'),
    /** Installation the token belongs to; requests from any other one are refused. */
    deviceHash: text('device_hash'),
    deviceName: text('device_name').notNull().default(''),
    lastAccessAt: integer('last_access_at'),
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
    lastSpeedMps: real('last_speed_mps'),
    lastHeading: real('last_heading'),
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
    ...addressColumns(),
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
    weightKg: real('weight_kg'),
    volumeM3: real('volume_m3'),
    /** pending | assigned | en_route_pickup | picked_up | en_route_dropoff | arrived | delivered | failed | canceled. */
    status: text('status').notNull().default('pending'),
    courierId: text('courier_id').references(() => couriers.id),
    codeHash: text('code_hash').notNull(),
    recipientCode: text('recipient_code'),
    codeAttempts: integer('code_attempts').notNull().default(0),
    dueAt: integer('due_at').notNull(),
    createdAt: integer('created_at').notNull(),
    assignedAt: integer('assigned_at'),
    enRoutePickupAt: integer('en_route_pickup_at'),
    pickedUpAt: integer('picked_up_at'),
    enRouteDropoffAt: integer('en_route_dropoff_at'),
    arrivedAt: integer('arrived_at'),
    deliveredAt: integer('delivered_at'),
    failedAt: integer('failed_at'),
    failureReason: text('failure_reason').notNull().default(''),
    /** One of OCCURRENCE_REASONS while the status is failed. */
    failureCode: text('failure_code').notNull().default(''),
    canceledAt: integer('canceled_at'),
    receivedBy: text('received_by').notNull().default(''),
    distanceM: integer('distance_m'),
    version: integer('version').notNull().default(1),
    publicToken: text('public_token'),
    etaAt: integer('eta_at'),
    etaUpdatedAt: integer('eta_updated_at'),
    slaState: text('sla_state').notNull().default(''),
  },
  (t) => [
    uniqueIndex('orders_number_uq').on(t.businessId, t.number),
    uniqueIndex('orders_public_token_uq').on(t.publicToken),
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
  (t) => [
    index('order_events_order_idx').on(t.orderId, t.at),
    index('order_events_courier_idx').on(t.courierId, t.at),
    index('order_events_type_idx').on(t.type, t.at),
  ],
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

export const courierTrackPoints = sqliteTable(
  'courier_track_points',
  {
    courierId: text('courier_id')
      .notNull()
      .references(() => couriers.id),
    pointId: text('point_id').notNull(),
    businessId: text('business_id').notNull(),
    lat: real('lat').notNull(),
    lng: real('lng').notNull(),
    accuracy: real('accuracy'),
    at: integer('at').notNull(),
    receivedAt: integer('received_at').notNull(),
    isMocked: integer('is_mocked', { mode: 'boolean' }).notNull().default(false),
    provider: text('provider').notNull().default(''),
    speedMps: real('speed_mps'),
    heading: real('heading'),
  },
  (t) => [
    primaryKey({ columns: [t.courierId, t.pointId] }),
    index('courier_track_points_idx').on(t.courierId, t.at),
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

export const pods = sqliteTable('pods', {
  orderId: text('order_id')
    .primaryKey()
    .references(() => orders.id),
  businessId: text('business_id').notNull(),
  courierId: text('courier_id').notNull(),
  receivedBy: text('received_by').notNull(),
  photoData: text('photo_data'),
  photoType: text('photo_type'),
  photoKey: text('photo_key'),
  signatureData: text('signature_data'),
  signatureType: text('signature_type'),
  signatureKey: text('signature_key'),
  lat: real('lat'),
  lng: real('lng'),
  capturedAt: integer('captured_at'),
  createdAt: integer('created_at').notNull(),
});

export const chatMessages = sqliteTable(
  'chat_messages',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id').notNull(),
    orderId: text('order_id').references(() => orders.id),
    courierId: text('courier_id').notNull(),
    /** dispatch | courier. */
    sender: text('sender').notNull(),
    senderUserId: text('sender_user_id'),
    body: text('body').notNull(),
    at: integer('at').notNull(),
    readAt: integer('read_at'),
    /** text | audio; a voice message keeps an empty body. */
    kind: text('kind').notNull().default('text'),
    /** Base64 bytes, type sniffed at upload (src/lib/audio.ts). */
    audioData: text('audio_data'),
    audioType: text('audio_type'),
    durationMs: integer('duration_ms'),
  },
  (t) => [
    index('chat_messages_order_idx').on(t.orderId, t.at),
    index('chat_messages_courier_idx').on(t.businessId, t.courierId, t.at),
    index('chat_messages_at_idx').on(t.at),
  ],
);

export const occurrences = sqliteTable(
  'occurrences',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id').notNull(),
    orderId: text('order_id').notNull(),
    courierId: text('courier_id'),
    reason: text('reason').notNull(),
    note: text('note').notNull().default(''),
    photoData: text('photo_data'),
    photoType: text('photo_type'),
    photoKey: text('photo_key'),
    lat: real('lat'),
    lng: real('lng'),
    at: integer('at').notNull(),
  },
  (t) => [index('occurrences_order_idx').on(t.orderId, t.at)],
);

export const idempotencyMutations = sqliteTable(
  'idempotency_mutations',
  {
    scope: text('scope').notNull(),
    mutationId: text('mutation_id').notNull(),
    businessId: text('business_id').notNull(),
    status: integer('status').notNull(),
    body: text('body').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.mutationId] })],
);

export const alerts = sqliteTable(
  'alerts',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id').notNull(),
    orderId: text('order_id'),
    courierId: text('courier_id'),
    type: text('type').notNull(),
    severity: text('severity').notNull().default('warning'),
    message: text('message').notNull().default(''),
    data: text('data').notNull().default('{}'),
    status: text('status').notNull().default('open'),
    dedupeKey: text('dedupe_key').notNull().default(''),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    acknowledgedAt: integer('acknowledged_at'),
    acknowledgedBy: text('acknowledged_by'),
    resolvedAt: integer('resolved_at'),
  },
  (t) => [
    index('alerts_business_status_idx').on(t.businessId, t.status, t.createdAt),
    index('alerts_dedupe_idx').on(t.businessId, t.dedupeKey, t.status),
  ],
);

export const routePlans = sqliteTable(
  'route_plans',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id').notNull(),
    name: text('name').notNull().default(''),
    requestJson: text('request_json').notNull(),
    resultJson: text('result_json').notNull(),
    geometryJson: text('geometry_json'),
    distanceM: integer('distance_m'),
    durationS: integer('duration_s'),
    source: text('source'),
    departureAt: integer('departure_at'),
    createdBy: text('created_by'),
    assignedCourierId: text('assigned_courier_id'),
    assignedAt: integer('assigned_at'),
    acknowledgedAt: integer('acknowledged_at'),
    status: text('status').notNull().default('draft'),
    createdAt: integer('created_at').notNull(),
    /** Last change of the stop list after it was sent; screens refetch the stops when it moves. */
    updatedAt: integer('updated_at'),
  },
  (t) => [
    index('route_plans_business_idx').on(t.businessId, t.createdAt),
    index('route_plans_courier_idx').on(t.assignedCourierId, t.assignedAt),
  ],
);

export const routePlanStops = sqliteTable(
  'route_plan_stops',
  {
    ...addressColumns(),
    id: text('id').primaryKey(),
    planId: text('plan_id').notNull(),
    businessId: text('business_id').notNull(),
    seq: integer('seq').notNull(),
    type: text('type').notNull(),
    label: text('label').notNull().default(''),
    lat: real('lat').notNull(),
    lng: real('lng').notNull(),
    orderId: text('order_id'),
    pairId: text('pair_id'),
    readyFrom: integer('ready_from'),
    dueBy: integer('due_by'),
    serviceMinutes: integer('service_minutes').notNull().default(3),
    eta: integer('eta'),
    serviceStart: integer('service_start'),
    waitMs: integer('wait_ms'),
    marginMin: integer('margin_min'),
    feasible: integer('feasible').notNull().default(1),
    infeasibleReason: text('infeasible_reason').notNull().default(''),
    legGeometryJson: text('leg_geometry_json'),
    legDistanceM: integer('leg_distance_m'),
    legDurationS: integer('leg_duration_s'),
  },
  (t) => [index('route_plan_stops_plan_idx').on(t.planId, t.seq)],
);

export const riskZones = sqliteTable(
  'risk_zones',
  {
    id: text('id').primaryKey(),
    uf: text('uf').notNull(),
    ibgeMunicipio: text('ibge_municipio'),
    externalRef: text('external_ref').notNull(),
    provider: text('provider').notNull(),
    /** favela | bairro | cisp | setor | via | manual. */
    kind: text('kind').notNull(),
    name: text('name').notNull(),
    /** GeoJSON MultiPolygon coordinates. */
    geom: text('geom').notNull(),
    minLng: real('min_lng').notNull(),
    minLat: real('min_lat').notNull(),
    maxLng: real('max_lng').notNull(),
    maxLat: real('max_lat').notNull(),
    scoreEstrutural: real('score_estrutural').notNull().default(0),
    scoreHistorico: real('score_historico').notNull().default(0),
    manualBlock: integer('manual_block').notNull().default(0),
    /** null for public data shared by every business. */
    businessId: text('business_id'),
    properties: text('properties').notNull().default('{}'),
    validFrom: integer('valid_from').notNull(),
    validTo: integer('valid_to'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('risk_zones_ref_uq').on(t.provider, t.externalRef),
    index('risk_zones_bbox_idx').on(t.minLng, t.maxLng, t.minLat, t.maxLat),
    index('risk_zones_business_idx').on(t.businessId),
  ],
);

export const riskEvents = sqliteTable(
  'risk_events',
  {
    id: text('id').primaryKey(),
    provider: text('provider').notNull(),
    externalRef: text('external_ref').notNull(),
    category: text('category').notNull(),
    severity: real('severity').notNull(),
    lat: real('lat').notNull(),
    lng: real('lng').notNull(),
    radiusM: integer('radius_m').notNull(),
    occurredAt: integer('occurred_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
    businessId: text('business_id'),
    /** Unconfirmed single-driver reports never block a street on their own. */
    confirmed: integer('confirmed').notNull().default(0),
    payload: text('payload').notNull().default('{}'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('risk_events_ref_uq').on(t.provider, t.externalRef),
    index('risk_events_exp_idx').on(t.expiresAt),
  ],
);

export const driverDetours = sqliteTable(
  'driver_detours',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id').notNull(),
    courierId: text('courier_id').notNull(),
    orderId: text('order_id'),
    routeId: text('route_id'),
    category: text('category').notNull(),
    reason: text('reason').notNull(),
    note: text('note').notNull().default(''),
    lat: real('lat').notNull(),
    lng: real('lng').notNull(),
    accuracyM: real('accuracy_m'),
    reportedAt: integer('reported_at').notNull(),
    clientId: text('client_id').notNull(),
    riskEventId: text('risk_event_id'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('driver_detours_client_uq').on(t.courierId, t.clientId),
    index('driver_detours_business_idx').on(t.businessId, t.reportedAt),
  ],
);

export const riskAudit = sqliteTable(
  'risk_audit',
  {
    auditKey: text('audit_key').primaryKey(),
    businessId: text('business_id').notNull(),
    requestedBy: text('requested_by').notNull(),
    requestedAt: integer('requested_at').notNull(),
    request: text('request').notNull(),
    zones: text('zones').notNull(),
    events: text('events').notNull(),
    engine: text('engine').notNull(),
    enginePayload: text('engine_payload'),
    safeRoute: text('safe_route'),
    fastRoute: text('fast_route'),
    result: text('result').notNull(),
    destinationInCritical: integer('destination_in_critical').notNull().default(0),
    approvedBy: text('approved_by'),
    approvedAt: integer('approved_at'),
    payloadSha256: text('payload_sha256').notNull(),
  },
  (t) => [index('risk_audit_business_idx').on(t.businessId, t.requestedAt)],
);

export const riskSyncState = sqliteTable('risk_sync_state', {
  provider: text('provider').primaryKey(),
  lastAttemptAt: integer('last_attempt_at').notNull(),
  lastOkAt: integer('last_ok_at'),
  items: integer('items').notNull().default(0),
  error: text('error').notNull().default(''),
  /** JSON report of the last run: states read, page cap, rate limit. */
  meta: text('meta').notNull().default('{}'),
});

/** Recent mentions found on the web, per area, so the paid search is not repeated. */
export const riskBuzzCache = sqliteTable('risk_buzz_cache', {
  key: text('key').primaryKey(),
  payload: text('payload').notNull(),
  checkedAt: integer('checked_at').notNull(),
});

/** Money spent on the paid search per Brasília day, in millionths of a dollar. */
export const riskBuzzSpend = sqliteTable('risk_buzz_spend', {
  day: text('day').primaryKey(),
  microUsd: integer('micro_usd').notNull().default(0),
});

/** Branding of the shipping labels. Graphics are validated `^GFA` fields (src/domain/gfa.ts). */
export const companySettings = sqliteTable('company_settings', {
  businessId: text('business_id')
    .primaryKey()
    .references(() => businesses.id),
  companyName: text('company_name').notNull().default(''),
  includeLogo: integer('include_logo', { mode: 'boolean' }).notNull().default(true),
  logoDataUrl: text('logo_data_url'),
  logoZpl100x150: text('logo_zpl_100x150'),
  logoZpl100x50: text('logo_zpl_100x50'),
  logoWidthDots100x150: integer('logo_width_dots_100x150'),
  logoHeightDots100x150: integer('logo_height_dots_100x150'),
  logoWidthDots100x50: integer('logo_width_dots_100x50'),
  logoHeightDots100x50: integer('logo_height_dots_100x50'),
  updatedAt: integer('updated_at').notNull(),
});

/** Control row of the optional demo seed (src/seed/runtime.ts). */
export const demoState = sqliteTable('demo_state', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

/**
 * GPS anti-fraud signals: one open row per courier and signal. Repeated pings only move
 * `lastAt`; the dispatcher alert is raised when the row is opened.
 */
export const gpsSignals = sqliteTable(
  'gps_signals',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id').notNull(),
    courierId: text('courier_id').notNull(),
    /** mock_gps | ip_mismatch | impossible_speed. */
    signal: text('signal').notNull(),
    /** position | checkin | delivery. */
    source: text('source').notNull().default('position'),
    firstAt: integer('first_at').notNull(),
    lastAt: integer('last_at').notNull(),
    hits: integer('hits').notNull().default(1),
    data: text('data').notNull().default('{}'),
    resolvedAt: integer('resolved_at'),
  },
  (t) => [index('gps_signals_courier_idx').on(t.businessId, t.courierId, t.resolvedAt)],
);

/** Where a business wants order events delivered (src/services/webhooks-out.ts). */
export const webhookEndpoints = sqliteTable(
  'webhook_endpoints',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id').notNull(),
    url: text('url').notNull(),
    /** Signing key: shown once to the admin, used on every delivery. */
    secret: text('secret').notNull(),
    events: text('events').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('webhook_endpoints_business_idx').on(t.businessId)],
);

export const webhookDeliveries = sqliteTable(
  'webhook_deliveries',
  {
    id: text('id').primaryKey(),
    endpointId: text('endpoint_id').notNull(),
    businessId: text('business_id').notNull(),
    event: text('event').notNull(),
    payload: text('payload').notNull(),
    /** pending | ok | failed. */
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    responseStatus: integer('response_status'),
    error: text('error').notNull().default(''),
    createdAt: integer('created_at').notNull(),
    nextAttemptAt: integer('next_attempt_at').notNull(),
    lastAttemptAt: integer('last_attempt_at'),
  },
  (t) => [
    index('webhook_deliveries_due_idx').on(t.status, t.nextAttemptAt),
    index('webhook_deliveries_endpoint_idx').on(t.endpointId, t.createdAt),
  ],
);

/** Who invited, activated, approved, suspended or revoked each driver, per company. */
export const courierAudit = sqliteTable(
  'courier_audit',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id').notNull(),
    courierId: text('courier_id').notNull(),
    action: text('action').notNull(),
    /** null when the driver acted from the app. */
    actorUserId: text('actor_user_id'),
    actorName: text('actor_name').notNull().default(''),
    at: integer('at').notNull(),
    detail: text('detail').notNull().default(''),
    /** Hash of a redeemed code, so a second attempt reads as "already used". */
    codeHash: text('code_hash'),
  },
  (t) => [
    index('courier_audit_courier_idx').on(t.businessId, t.courierId, t.at),
    index('courier_audit_code_idx').on(t.codeHash),
  ],
);

/** A change to a route in execution, waiting for the driver (and the record of the answer). */
export const routeProposals = sqliteTable(
  'route_proposals',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id').notNull(),
    courierId: text('courier_id').notNull(),
    orderId: text('order_id'),
    kind: text('kind').notNull(),
    status: text('status').notNull().default('pending'),
    payloadJson: text('payload_json').notNull(),
    baseJson: text('base_json').notNull(),
    summaryJson: text('summary_json').notNull(),
    proposedBy: text('proposed_by').notNull(),
    proposedByName: text('proposed_by_name').notNull().default(''),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
    respondedAt: integer('responded_at'),
    respondedBy: text('responded_by'),
    declineReason: text('decline_reason').notNull().default(''),
    declineNote: text('decline_note').notNull().default(''),
  },
  (t) => [index('route_proposals_business_idx').on(t.businessId, t.createdAt)],
);

export const geocodeCache = sqliteTable(
  'geocode_cache',
  {
    key: text('key').primaryKey(),
    results: text('results').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('geocode_cache_created_idx').on(t.createdAt)],
);
