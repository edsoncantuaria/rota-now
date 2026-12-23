import { z } from 'zod';
import {
  ADDRESS_KEYS,
  ADDRESS_MAX,
  ADDRESS_TEXT_MAX,
  cepDigits,
  composeAddress,
  type AddressKey,
} from './address-fields';
import { REGION_IDS } from './city';
import { MAX_VOLUME_M3, MAX_WEIGHT_KG } from './capacity';
import { ORDER_STATUSES, VEHICLES } from './orders';
import { WEBHOOK_EVENTS } from './webhook-events';

const text = (min: number, max: number) => z.string().trim().min(min).max(max);

/**
 * Brazilian phone: 10 or 11 digits (area code + number); +55, spaces, dashes and parentheses are
 * dropped. A number typed with "+" and another country code keeps it ("+" and 8 to 15 digits).
 */
export const phone = z
  .string()
  .trim()
  .transform((v) => {
    const digits = v.replace(/\D/g, '');
    if (v.startsWith('+') && !digits.startsWith('55')) return `+${digits}`;
    return digits.replace(/^55(?=\d{10,11}$)/, '');
  })
  .pipe(z.string().regex(/^(?:[1-9]{2}9?\d{8}|\+[1-9]\d{7,14})$/, 'invalid_phone'));

const weight = z.number().positive().max(MAX_WEIGHT_KG);
const volume = z.number().positive().max(MAX_VOLUME_M3);
const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);

/** Optional pieces of an address; "S/N" is a valid number. */
const addressFields = Object.fromEntries(
  ADDRESS_KEYS.map((key) => [key, z.string().trim().max(ADDRESS_MAX[key]).optional()]),
) as Record<AddressKey, z.ZodOptional<z.ZodString>>;

/** When the pieces come with a street, the display text is composed here, not by the client. */
function composed<T extends z.ZodTypeAny>(schema: T): z.ZodEffects<T, z.output<T>, z.input<T>> {
  return z.preprocess((value) => {
    if (!value || typeof value !== 'object') return value;
    const input = { ...(value as Record<string, unknown>) };
    if (typeof input.cep === 'string') input.cep = cepDigits(input.cep);
    if (typeof input.uf === 'string') input.uf = input.uf.trim().toUpperCase();
    if (typeof input.street === 'string' && input.street.trim())
      input.address = composeAddress(input);
    return input;
  }, schema) as z.ZodEffects<T, z.output<T>, z.input<T>>;
}

/** A one-off pickup at a client or supplier address that is not a registered place. */
const oneOffPickup = composed(
  z.object({
    ...addressFields,
    name: z.string().trim().max(80).optional(),
    address: z.string().trim().min(6).max(ADDRESS_TEXT_MAX),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  }),
);

const orderFields = z
  .object({
    ...addressFields,
    customer: text(3, 80),
    customerPhone: phone,
    address: text(6, ADDRESS_TEXT_MAX),
    region: z.enum(REGION_IDS),
    /** A registered place; or `pickup` for a one-off address. Exactly one of the two. */
    storeId: z.string().uuid().optional(),
    pickup: oneOffPickup.optional(),
    note: z.string().trim().max(140).default(''),
    /** Real destination from the address search; absent falls back to the region point. */
    destLat: lat.optional(),
    destLng: lng.optional(),
    dueAt: z.number().int().positive().optional(),
    weightKg: weight.optional(),
    volumeM3: volume.optional(),
  })
  .refine((v) => (v.destLat === undefined) === (v.destLng === undefined), {
    message: 'invalid_data',
  })
  .refine((v) => (v.storeId === undefined) !== (v.pickup === undefined), {
    message: 'invalid_data',
    path: ['storeId'],
  });

export const orderInput = composed(orderFields);

export const courierInput = z.object({
  name: text(3, 60),
  phone,
  vehicle: z.enum(VEHICLES),
  capacityKg: weight.optional(),
  capacityM3: volume.optional(),
});

/** Null clears a limit. */
export const capacityInput = z.object({
  capacityKg: weight.nullable(),
  capacityM3: volume.nullable(),
});

export const assignInput = z.object({
  courierId: z.string().uuid(),
  /** Courier the dispatcher saw on screen (null = none). A mismatch means someone else changed it first. */
  expectedCourierId: z.string().uuid().nullable(),
});

export const statusTransitionInput = z.object({
  to: z.enum(ORDER_STATUSES),
  expectedVersion: z.number().int().min(1).optional(),
  note: z.string().trim().max(200).optional(),
  reason: z.string().trim().max(200).optional(),
  code: z.lazy(() => z.enum(OCCURRENCE_REASONS)).optional(),
});

export const failInput = z.object({
  reason: text(2, 200),
  code: z.lazy(() => z.enum(OCCURRENCE_REASONS)).optional(),
  clientMutationId: z.string().trim().min(1).max(100).optional(),
});

export const enrollInput = z.object({
  invite: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{8}$/, 'invalid_invite'),
  consent: z.literal(true),
  consentVersion: text(1, 20),
  /** Random id of the app installation; the token only works together with it. */
  deviceId: text(8, 64),
  deviceName: z.string().trim().max(80).default(''),
});

/** What the device says about a fix (docs/app-contract.md). */
export const gpsEvidence = {
  isMocked: z.boolean().optional(),
  accuracyM: z.number().min(0).max(100_000).optional(),
  provider: z.string().trim().max(20).optional(),
};

export const pointInput = z.object({
  id: z.string().uuid(),
  lat,
  lng,
  accuracy: z.number().min(0).max(5000).optional(),
  at: z.number().int().positive(),
  /** Ground speed and course over ground reported by the receiver; absent when unknown. */
  speedMps: z.number().min(0).max(150).optional(),
  heading: z.number().min(0).max(360).optional(),
  ...gpsEvidence,
});

/** Optional body of a check-in (pickup, en route, arrive): where the device was. */
export const checkinInput = z
  .object({
    lat: lat.optional(),
    lng: lng.optional(),
    capturedAt: z.number().int().positive().optional(),
    ...gpsEvidence,
  })
  .refine((v) => (v.lat === undefined) === (v.lng === undefined), { message: 'invalid_data' });

/** What the driver confirmed when collecting away from the pickup point (never blocks it). */
export const offSiteInput = z.object({
  offSite: z.boolean().optional(),
  distanceM: z.number().int().min(0).max(40_000_000).optional(),
  locationUnavailable: z.boolean().optional(),
});

export const positionsInput = z.object({
  points: z.array(pointInput).min(1).max(200),
  battery: z.number().int().min(0).max(100).optional(),
  clientMutationId: z.string().trim().min(1).max(100).optional(),
});

export const deliverInput = z.object({
  code: z.string().regex(/^\d{4}$/, 'invalid_code'),
  receivedBy: z.string().trim().max(60).default(''),
  ...gpsEvidence,
  clientMutationId: z.string().trim().min(1).max(100).optional(),
});

export const podInput = z.object({
  pin: z.string().regex(/^\d{4}$/, 'invalid_pin'),
  receivedBy: text(2, 60),
  photo: z.string().min(16).max(2_000_000),
  signature: z.string().min(16).max(300_000),
  lat,
  lng,
  capturedAt: z.number().int().positive().optional(),
  ...gpsEvidence,
  clientMutationId: z.string().trim().min(1).max(100).optional(),
});

export const ISSUE_KINDS = ['absent', 'address', 'no_code', 'other'] as const;
export const OCCURRENCE_REASONS = [
  'absent',
  'address',
  'no_code',
  'refused',
  'damaged',
  'delayed',
  'other',
] as const;
export const issueInput = z
  .object({
    kind: z.enum(ISSUE_KINDS).optional(),
    reason: z.enum(OCCURRENCE_REASONS).optional(),
    note: z.string().trim().max(1000).default(''),
    photo: z.string().min(16).max(2_000_000).optional(),
    lat: lat.optional(),
    lng: lng.optional(),
    clientMutationId: z.string().trim().min(1).max(100).optional(),
  })
  .refine((v) => v.kind !== undefined || v.reason !== undefined, { message: 'missing_reason' })
  .refine((v) => (v.lat === undefined) === (v.lng === undefined), { message: 'invalid_data' });

export const rescheduleInput = z.object({
  dueAt: z.number().int().positive(),
  expectedVersion: z.number().int().min(1),
});

export const webhookInput = z.object({
  url: z.string().trim().url().max(300),
  events: z
    .array(z.enum(WEBHOOK_EVENTS))
    .min(1)
    .transform((list) => [...new Set(list)]),
});

export const sharingInput = z.object({
  sharing: z.boolean(),
  clientMutationId: z.string().trim().min(1).max(100).optional(),
});

/** A text or a voice recording (data URL plus its length), never both. */
export const chatInput = z
  .object({
    body: text(1, 1000).optional(),
    audio: z.string().max(1_500_000, 'audio_too_large').optional(),
    durationMs: z.number().int().min(300).max(181_000).optional(),
    clientMutationId: z.string().trim().min(1).max(100).optional(),
  })
  .refine(
    (v) =>
      v.audio === undefined
        ? v.body !== undefined && v.durationMs === undefined
        : v.body === undefined && v.durationMs !== undefined,
    { message: 'invalid_data' },
  );

/** One charge attempt against the delivery fee. `amountCents` below the fee = partial payment. */
export const paymentInput = z
  .object({
    method: z.enum(['pix', 'card']),
    installments: z.number().int().min(1).max(12).default(1),
    amountCents: z.number().int().min(50).max(5_000_000).optional(),
  })
  .refine((v) => v.method === 'card' || v.installments === 1, {
    message: 'invalid_installments',
  });

export const PERIODS = ['today', 'yesterday', '7d', 'all'] as const;
export const courierHistoryQuery = z.object({
  from: z.coerce.number().int().min(0).default(0),
  to: z.coerce.number().int().positive().optional(),
  status: z.enum(['all', 'pickup', 'delivered', 'failed']).default('all'),
  cursor: z
    .string()
    .regex(/^\d{1,15}:[\w-]{1,64}$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const historyQuery = z.object({
  period: z.enum(PERIODS).default('today'),
  status: z.enum(['delivered', 'failed']).default('delivered'),
  courierId: z.string().uuid().optional(),
  q: z.string().trim().max(80).default(''),
});

export const deleteAccountInput = z.object({ password: z.string().min(1).max(200) });

export const ROLES = ['admin', 'dispatcher', 'viewer'] as const;
export const teamMemberInput = z.object({
  name: text(2, 60),
  email: z.string().trim().toLowerCase().email().max(120),
  password: z.string().min(8, 'password_short').max(200),
  role: z.enum(ROLES).default('dispatcher'),
});
export const teamRoleInput = z.object({ role: z.enum(ROLES) });

export const PLACE_KINDS = ['store', 'depot', 'fixed'] as const;

export const storeInput = composed(
  z.object({
    ...addressFields,
    kind: z.enum(PLACE_KINDS).default('store'),
    name: text(2, 80),
    address: z.string().trim().max(ADDRESS_TEXT_MAX).default(''),
    lat,
    lng,
  }),
);
export const storePatchInput = composed(
  z.object({
    ...addressFields,
    kind: z.enum(PLACE_KINDS).optional(),
    name: text(2, 80).optional(),
    address: z.string().trim().max(ADDRESS_TEXT_MAX).optional(),
    lat: lat.optional(),
    lng: lng.optional(),
    active: z.boolean().optional(),
  }),
);
export const deliveryWindowInput = z
  .object({
    weekday: z.number().int().min(0).max(6),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
  })
  .refine((v) => v.endMinute > v.startMinute, { message: 'invalid_window' });

export const settingsInput = z.object({
  geofenceRadiusM: z.number().int().min(10).max(2000),
  name: text(2, 80).optional(),
});

const placeFields = {
  ...addressFields,
  lat: lat.optional(),
  lng: lng.optional(),
  address: z.string().trim().min(3).max(ADDRESS_TEXT_MAX).optional(),
  label: z.string().trim().max(120).optional(),
  readyFrom: z.number().int().nonnegative().optional(),
  dueBy: z.number().int().positive().optional(),
  serviceMinutes: z.number().int().min(0).max(240).optional(),
};
const hasPlace = (v: { lat?: number; lng?: number; address?: string }): boolean =>
  (v.lat !== undefined && v.lng !== undefined) ||
  (v.lat === undefined && v.lng === undefined && typeof v.address === 'string');
export const placeInput = composed(
  z.object(placeFields).refine(hasPlace, { message: 'invalid_place' }),
);

export const planItemInput = z.object({
  id: z.string().trim().min(1).max(60).optional(),
  orderId: z.string().uuid().optional(),
  pickup: placeInput,
  dropoff: placeInput,
});

export const planSingleInput = composed(
  z
    .object({
      ...placeFields,
      type: z.enum(['pickup', 'dropoff']).optional(),
      orderId: z.string().uuid().optional(),
    })
    .refine(hasPlace, { message: 'invalid_place' }),
);

export const routePlanInput = z
  .object({
    start: placeInput,
    end: z
      .union([
        z.object({ mode: z.literal('return') }),
        composed(
          z
            .object({
              ...addressFields,
              lat: lat.optional(),
              lng: lng.optional(),
              address: z.string().trim().min(3).max(ADDRESS_TEXT_MAX).optional(),
              label: z.string().trim().max(120).optional(),
            })
            .refine(hasPlace, { message: 'invalid_place' }),
        ),
      ])
      .optional(),
    returnToStart: z.boolean().optional(),
    items: z.array(planItemInput).max(60).default([]),
    singles: z.array(planSingleInput).max(60).default([]),
    departureAt: z.number().int().positive().optional(),
    vehicle: z.enum(VEHICLES).optional(),
    name: z.string().trim().max(80).optional(),
    save: z.boolean().optional(),
  })
  .refine((v) => v.items.length + v.singles.length > 0, { message: 'empty_route' });

export const optimizeStopInput = composed(
  z
    .object({
      ...addressFields,
      id: z.string().trim().min(1).max(80).optional(),
      orderId: z.string().uuid().optional(),
      label: z.string().trim().max(120).optional(),
      lat: lat.optional(),
      lng: lng.optional(),
      address: z.string().trim().min(3).max(ADDRESS_TEXT_MAX).optional(),
    })
    .refine(hasPlace, { message: 'invalid_place' }),
);

export const optimizeInput = z.object({
  start: optimizeStopInput.optional(),
  end: optimizeStopInput.optional(),
  stops: z.array(optimizeStopInput).min(1).max(120),
  roundtrip: z.boolean().default(false),
  vehicle: z.enum(VEHICLES).optional(),
});

export const planAssignInput = z.object({ courierId: z.string().uuid() });

export const alertReassignInput = z.object({ courierId: z.string().uuid() });

export const importInput = z.object({
  format: z.enum(['json', 'csv']),
  data: z.union([z.string().max(2_000_000), z.array(z.record(z.unknown())).max(2000)]),
  dryRun: z.boolean().default(false),
});

export const searchQuery = { min: 1, max: 80 } as const;

export const planAckInput = z.object({ planId: z.string().uuid() });
export const planReorderInput = z.object({
  stopIds: z.array(z.string().uuid()).min(1).max(200),
});

export const declineInput = z.object({
  reason: z.enum(['too_far', 'no_capacity', 'unsafe', 'shift_end', 'other']).optional(),
  note: z.string().trim().max(140).optional(),
});
