/* Mercado Pago client: direct Pix charge (API), card through Checkout Pro (hosted preference,
 * installments up to 12x) and the monthly subscription (preapproval). Real endpoints by default;
 * MERCADOPAGO_API_URL only moves the base for tests, never the protocol. */

const DEFAULT_API = 'https://api.mercadopago.com';
const MAX_INSTALLMENTS = 12;

export interface MercadoPagoConfig {
  token: string;
  api: string;
}

export interface PixCharge {
  id: string;
  pixCode: string;
}

export interface CheckoutCharge {
  id: string;
  url: string;
}

export interface ProviderPayment {
  id: string;
  status: string;
  method: 'pix' | 'card' | 'unknown';
  installments: number;
  amountCents: number;
  externalReference: string;
}

export interface ProviderSubscription {
  id: string;
  status: string;
}

export function mercadoPagoConfig(env: {
  MERCADOPAGO_ACCESS_TOKEN?: string;
  MERCADOPAGO_API_URL?: string;
}): MercadoPagoConfig | null {
  if (!env.MERCADOPAGO_ACCESS_TOKEN) return null;
  return { token: env.MERCADOPAGO_ACCESS_TOKEN, api: env.MERCADOPAGO_API_URL || DEFAULT_API };
}

export const installmentsLimit = (): number => MAX_INSTALLMENTS;

async function call(
  config: MercadoPagoConfig,
  path: string,
  init: { method: string; body?: string; idempotencyKey?: string },
): Promise<unknown> {
  const res = await fetch(`${config.api}${path}`, {
    method: init.method,
    headers: {
      authorization: `Bearer ${config.token}`,
      'content-type': 'application/json',
      ...(init.idempotencyKey ? { 'x-idempotency-key': init.idempotencyKey } : {}),
    },
    body: init.body,
  });
  if (!res.ok) throw new Error(`mercado pago ${res.status} on ${path}`);
  return res.json();
}

/** Direct Pix charge: the webhook later reports approval. `payerEmail` identifies the payer. */
export async function createPixCharge(
  config: MercadoPagoConfig,
  input: {
    amountCents: number;
    description: string;
    externalReference: string;
    payerEmail: string;
  },
): Promise<PixCharge> {
  const body = {
    transaction_amount: input.amountCents / 100,
    description: input.description,
    payment_method_id: 'pix',
    external_reference: input.externalReference,
    payer: { email: input.payerEmail },
  };
  const data = (await call(config, '/v1/payments', {
    method: 'POST',
    body: JSON.stringify(body),
    idempotencyKey: input.externalReference,
  })) as {
    id: number | string;
    point_of_interaction?: { transaction_data?: { qr_code?: string } };
  };
  const qr = data.point_of_interaction?.transaction_data?.qr_code ?? '';
  return { id: String(data.id), pixCode: qr };
}

/** Card charge: hosted Checkout Pro preference, installments offered up to 12x. */
export async function createCardPreference(
  config: MercadoPagoConfig,
  input: {
    amountCents: number;
    title: string;
    externalReference: string;
    backUrl: string;
    currency: string;
  },
): Promise<CheckoutCharge> {
  const body = {
    items: [{ title: input.title, quantity: 1, unit_price: input.amountCents / 100 }],
    external_reference: input.externalReference,
    payment_methods: { installments: MAX_INSTALLMENTS },
    back_urls: { success: input.backUrl, pending: input.backUrl },
  };
  const data = (await call(config, '/checkout/preferences', {
    method: 'POST',
    body: JSON.stringify(body),
  })) as { id: string; init_point?: string };
  if (!data.init_point) throw new Error('mercado pago preference without init_point');
  return { id: data.id, url: data.init_point };
}

/** Monthly subscription without a pre-created plan: the payer approves on the hosted page. */
export async function createPreapproval(
  config: MercadoPagoConfig,
  input: {
    reason: string;
    amountCents: number;
    payerEmail: string;
    backUrl: string;
    externalReference: string;
    currency: string;
  },
): Promise<CheckoutCharge> {
  const body = {
    reason: input.reason,
    external_reference: input.externalReference,
    auto_recurring: {
      frequency: 1,
      frequency_type: 'months',
      transaction_amount: input.amountCents / 100,
      currency_id: input.currency,
    },
    payer_email: input.payerEmail,
    back_url: input.backUrl,
  };
  const data = (await call(config, '/preapproval', {
    method: 'POST',
    body: JSON.stringify(body),
    idempotencyKey: input.externalReference,
  })) as { id: string; init_point?: string };
  if (!data.init_point) throw new Error('mercado pago preapproval without init_point');
  return { id: data.id, url: data.init_point };
}

const methodOf = (paymentMethodId: string): 'pix' | 'card' | 'unknown' =>
  paymentMethodId === 'pix' ? 'pix' : paymentMethodId.includes('card') ? 'card' : 'unknown';

/** The payment the webhook points at; `external_reference` carries our payment row id. */
export async function getPayment(config: MercadoPagoConfig, id: string): Promise<ProviderPayment> {
  const data = (await call(config, `/v1/payments/${id}`, { method: 'GET' })) as {
    id: number | string;
    status: string;
    payment_method_id?: string;
    payment_type_id?: string;
    installments?: number;
    transaction_amount?: number;
    external_reference?: string;
  };
  return {
    id: String(data.id),
    status: data.status,
    method: data.payment_method_id ? methodOf(data.payment_method_id) : 'unknown',
    installments: data.installments ?? 1,
    amountCents: Math.round((data.transaction_amount ?? 0) * 100),
    externalReference: data.external_reference ?? '',
  };
}

export async function getPreapproval(
  config: MercadoPagoConfig,
  id: string,
): Promise<ProviderSubscription> {
  const data = (await call(config, `/preapproval/${id}`, { method: 'GET' })) as {
    id: string;
    status: string;
  };
  return { id: data.id, status: data.status };
}
