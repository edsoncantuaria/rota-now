/* Stripe client: Checkout Sessions for Pix and card (installments enabled when the account
 * supports them) and subscriptions through a pre-created recurring price. The API takes
 * form-encoded bodies; MERCADOPAGO-style base override only exists for tests. */

const DEFAULT_API = 'https://api.stripe.com';

export interface StripeConfig {
  key: string;
  api: string;
}

export interface CheckoutCharge {
  id: string;
  url: string;
}

export interface StripeSession {
  id: string;
  mode: string;
  paymentStatus: string;
  amountCents: number;
  reference: string;
}

export function stripeConfig(env: {
  STRIPE_SECRET_KEY?: string;
  STRIPE_API_URL?: string;
}): StripeConfig | null {
  if (!env.STRIPE_SECRET_KEY) return null;
  return { key: env.STRIPE_SECRET_KEY, api: env.STRIPE_API_URL || DEFAULT_API };
}

async function call(config: StripeConfig, path: string, form: URLSearchParams): Promise<unknown> {
  const res = await fetch(`${config.api}${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${config.key}`,
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });
  if (!res.ok) throw new Error(`stripe ${res.status} on ${path}`);
  return res.json();
}

function sessionForm(input: {
  amountCents: number;
  currency: string;
  title: string;
  reference: string;
  successUrl: string;
  cancelUrl: string;
  method: 'pix' | 'card';
}): URLSearchParams {
  const form = new URLSearchParams({
    mode: 'payment',
    client_reference_id: input.reference,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': input.currency.toLowerCase(),
    'line_items[0][price_data][product_data][name]': input.title,
    'line_items[0][price_data][unit_amount]': String(input.amountCents),
    'payment_method_types[0]': input.method,
    'metadata[reference]': input.reference,
  });
  if (input.method === 'card')
    form.set('payment_method_options[card][installments][enabled]', 'true');
  return form;
}

/** Pix or card charge through a hosted Checkout Session. */
export async function createSession(
  config: StripeConfig,
  input: {
    amountCents: number;
    currency: string;
    title: string;
    reference: string;
    successUrl: string;
    cancelUrl: string;
    method: 'pix' | 'card';
  },
): Promise<CheckoutCharge> {
  const data = (await call(config, '/v1/checkout/sessions', sessionForm(input))) as {
    id: string;
    url?: string;
  };
  if (!data.url) throw new Error('stripe session without url');
  return { id: data.id, url: data.url };
}

/** Monthly subscription bound to a pre-created recurring price (STRIPE_SUBSCRIPTION_PRICE_ID). */
export async function createSubscriptionSession(
  config: StripeConfig,
  input: {
    priceId: string;
    reference: string;
    successUrl: string;
    cancelUrl: string;
  },
): Promise<CheckoutCharge> {
  const form = new URLSearchParams({
    mode: 'subscription',
    client_reference_id: input.reference,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    'line_items[0][price]': input.priceId,
    'line_items[0][quantity]': '1',
    'metadata[reference]': input.reference,
    'subscription_data[metadata][reference]': input.reference,
  });
  const data = (await call(config, '/v1/checkout/sessions', form)) as {
    id: string;
    url?: string;
  };
  if (!data.url) throw new Error('stripe subscription session without url');
  return { id: data.id, url: data.url };
}

/** Re-reads a session when the webhook carries only its id. */
export async function getSession(config: StripeConfig, id: string): Promise<StripeSession> {
  const res = await fetch(`${config.api}/v1/checkout/sessions/${id}`, {
    headers: { authorization: `Bearer ${config.key}` },
  });
  if (!res.ok) throw new Error(`stripe ${res.status} on session ${id}`);
  const data = (await res.json()) as {
    id: string;
    mode: string;
    payment_status?: string;
    amount_total?: number;
    client_reference_id?: string;
  };
  return {
    id: data.id,
    mode: data.mode,
    paymentStatus: data.payment_status ?? 'unpaid',
    amountCents: data.amount_total ?? 0,
    reference: data.client_reference_id ?? '',
  };
}
