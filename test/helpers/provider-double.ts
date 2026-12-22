/* HTTP doubles for the payment provider APIs (tests only). They implement just the endpoints
 * the real clients call, record what arrives, and expose helpers that sign webhooks exactly
 * like the providers do. Production code never imports this file. */
import { createHmac } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';

export const hmacHex = (secret: string, data: string): string =>
  createHmac('sha256', secret).update(data).digest('hex');

const readBody = async (request: IncomingMessage): Promise<string> => {
  let body = '';
  for await (const chunk of request) body += chunk;
  return body;
};

type Json = Record<string, unknown>;

/** Mercado Pago: payments API, preferences, preapprovals. `setPayment` drives the webhook answers. */
export function createMercadoPagoDouble() {
  const created: Json[] = [];
  const payments = new Map<string, Json>();
  const server: Server = createServer(async (request, response) => {
    const body = await readBody(request);
    const json = (data: Json) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(data));
    };
    const route = `${request.method} ${request.url?.split('?')[0]}`;
    if (route === 'POST /v1/payments') {
      const data = JSON.parse(body) as Json;
      created.push({ endpoint: 'payment', ...data });
      const payment = {
        id: 'mp-pix-1',
        status: 'pending',
        external_reference: data.external_reference ?? '',
        transaction_amount: data.transaction_amount ?? 0,
        payment_method_id: 'pix',
        installments: 1,
        point_of_interaction: { transaction_data: { qr_code: '000201PIXROTANOW' } },
      };
      payments.set('mp-pix-1', payment);
      return json(payment);
    }
    if (route === 'POST /checkout/preferences') {
      created.push({ endpoint: 'preference', ...(JSON.parse(body) as Json) });
      return json({ id: 'pref-1', init_point: 'https://mp.test/checkout/pref-1' });
    }
    if (route === 'POST /preapproval') {
      created.push({ endpoint: 'preapproval', ...(JSON.parse(body) as Json) });
      return json({ id: 'pre-1', init_point: 'https://mp.test/subscription/pre-1' });
    }
    if (request.method === 'GET' && request.url?.startsWith('/v1/payments/')) {
      const id = request.url.slice('/v1/payments/'.length);
      const payment = payments.get(id);
      if (!payment) {
        response.writeHead(404).end();
        return;
      }
      return json(payment);
    }
    if (request.method === 'GET' && request.url?.startsWith('/preapproval/')) {
      const id = request.url.slice('/preapproval/'.length);
      return json({ id, status: 'authorized' });
    }
    response.writeHead(404).end();
  });
  /** Overrides what GET /v1/payments/:id answers (status, method, installments, reference). */
  const setPayment = (id: string, fields: Json) =>
    payments.set(id, { id, status: 'pending', transaction_amount: 0, installments: 1, ...fields });
  return { server, created, payments, setPayment };
}

/** Signs a Mercado Pago webhook the way their SDK documents it. */
export const mercadoPagoSignature = (
  secret: string,
  dataId: string,
  requestId: string,
  ts = Math.floor(Date.now() / 1000),
): string => `ts=${ts},v1=${hmacHex(secret, `id:${dataId};request-id:${requestId};ts:${ts};`)}`;

interface StripeSessionState {
  id: string;
  mode: string;
  payment_status: string;
  amount_total: number;
  client_reference_id: string;
  subscription: string;
  payment_method_types: string[];
  metadata: Record<string, string>;
}

/** Stripe: checkout sessions. `setSession` drives what webhook re-reads resolve to. */
export function createStripeDouble() {
  const sessions = new Map<string, StripeSessionState>();
  const server: Server = createServer(async (request, response) => {
    const body = await readBody(request);
    const json = (data: Json) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(data));
    };
    if (request.method === 'POST' && request.url === '/v1/checkout/sessions') {
      const form = new URLSearchParams(body);
      const id = `cs_${sessions.size + 1}`;
      const session: StripeSessionState = {
        id,
        mode: form.get('mode') ?? 'payment',
        payment_status: form.get('mode') === 'subscription' ? 'paid' : 'unpaid',
        amount_total: Number(form.get('line_items[0][price_data][unit_amount]') ?? 0),
        client_reference_id: form.get('client_reference_id') ?? '',
        subscription: form.get('mode') === 'subscription' ? `sub_${id}` : '',
        payment_method_types: [form.get('payment_method_types[0]') ?? 'card'],
        metadata: { reference: form.get('metadata[reference]') ?? '' },
      };
      sessions.set(id, session);
      return json({ id, url: `https://stripe.test/checkout/${id}` });
    }
    response.writeHead(404).end();
  });
  const setSession = (id: string, fields: Partial<StripeSessionState>) => {
    const current = sessions.get(id);
    if (current) sessions.set(id, { ...current, ...fields });
  };
  return { server, sessions, setSession };
}

/** Signs a Stripe webhook over the raw body (`t=... , v1=HMAC(t.body)`). */
export const stripeSignature = (secret: string, rawBody: string): string => {
  const t = Math.floor(Date.now() / 1000);
  return `t=${t},v1=${hmacHex(secret, `${t}.${rawBody}`)}`;
};
