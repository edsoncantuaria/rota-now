import { z } from 'zod';
import { REGION_IDS } from './city';

const text = (min: number, max: number) => z.string().trim().min(min).max(max);

/** Brazilian phone: 10 or 11 digits (area code + number); +55, spaces, dashes and parentheses are dropped. */
export const phone = z
  .string()
  .trim()
  .transform((v) => v.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''))
  .pipe(z.string().regex(/^[1-9]{2}9?\d{8}$/, 'invalid_phone'));

const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);

export const orderInput = z
  .object({
    customer: text(3, 80),
    customerPhone: phone,
    address: text(6, 120),
    region: z.enum(REGION_IDS),
    storeId: z.string().uuid(),
    note: z.string().trim().max(140).default(''),
    /** Real destination from the address search; absent falls back to the region point. */
    destLat: lat.optional(),
    destLng: lng.optional(),
  })
  .refine((v) => (v.destLat === undefined) === (v.destLng === undefined), {
    message: 'invalid_data',
  });

export const courierInput = z.object({
  name: text(3, 60),
  phone,
  vehicle: z.enum(['bike', 'moto']),
});

export const assignInput = z.object({
  courierId: z.string().uuid(),
  /** Courier the dispatcher saw on screen (null = none). A mismatch means someone else changed it first. */
  expectedCourierId: z.string().uuid().nullable(),
});

export const enrollInput = z.object({
  invite: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{8}$/, 'invalid_invite'),
  consent: z.literal(true),
  consentVersion: text(1, 20),
});

export const pointInput = z.object({
  id: z.string().uuid(),
  lat,
  lng,
  accuracy: z.number().min(0).max(5000).optional(),
  at: z.number().int().positive(),
});

export const positionsInput = z.object({
  points: z.array(pointInput).min(1).max(200),
  battery: z.number().int().min(0).max(100).optional(),
});

export const deliverInput = z.object({
  code: z.string().regex(/^\d{4}$/, 'invalid_code'),
  receivedBy: z.string().trim().max(60).default(''),
});

export const ISSUE_KINDS = ['absent', 'address', 'no_code', 'other'] as const;
export const issueInput = z.object({ kind: z.enum(ISSUE_KINDS) });

export const sharingInput = z.object({ sharing: z.boolean() });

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
export const historyQuery = z.object({
  period: z.enum(PERIODS).default('today'),
  courierId: z.string().uuid().optional(),
  q: z.string().trim().max(80).default(''),
});

export const deleteAccountInput = z.object({ password: z.string().min(1).max(200) });
