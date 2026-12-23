/* Outbound webhooks: order events become queued deliveries (an outbox), sent with an HMAC
 * signature and retried with backoff. Redirects are never followed. */
import { and, asc, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import type { WebhookEvent } from '../domain/webhook-events';
import { orders, webhookDeliveries, webhookEndpoints } from '../db/schema';
import type { Env } from '../env';
import { hmacSha256Hex, newId, randomToken } from '../lib/crypto';
import { DAY, MINUTE } from '../lib/time';

export const PING_EVENT = 'ping';

export const MAX_ENDPOINTS = 5;
export const MAX_ATTEMPTS = 6;
/** Wait after the 1st, 2nd … failed attempt. */
const BACKOFF = [1, 5, 30, 120, 720].map((minutes) => minutes * MINUTE);
const TIMEOUT_MS = 5000;
const BATCH = 20;
/** A claimed delivery is not taken again while its request is still running. */
const LEASE_MS = MINUTE;

/** Order timeline types that are published, under their public names. */
const PUBLISHED: Record<string, WebhookEvent> = {
  created: 'order.created',
  assigned: 'order.assigned',
  reassigned: 'order.assigned',
  picked_up: 'order.picked_up',
  delivered: 'order.delivered',
  pod: 'order.delivered',
  failed: 'order.failed',
  rescheduled: 'order.rescheduled',
  canceled: 'order.canceled',
};

const PRIVATE_HOST =
  /^(localhost|.*\.localhost|.*\.local|.*\.internal|0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|\[)/i;

/** HTTPS to a public host name; local tests opt out with WEBHOOK_ALLOW_LOCAL. */
export function webhookUrlAllowed(value: string, allowLocal: boolean): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  if (allowLocal) return url.protocol === 'http:' || url.protocol === 'https:';
  return (
    url.protocol === 'https:' && url.hostname.includes('.') && !PRIVATE_HOST.test(url.hostname)
  );
}

export const signPayload = async (secret: string, timestamp: number, body: string) =>
  `t=${timestamp},v1=${await hmacSha256Hex(secret, `${timestamp}.${body}`)}`;

const eventsOf = (row: { events: string }): WebhookEvent[] =>
  JSON.parse(row.events) as WebhookEvent[];

async function queue(
  db: AppDb,
  endpoint: { id: string; businessId: string },
  event: string,
  data: Record<string, unknown>,
  now: number,
): Promise<string> {
  const id = newId();
  await db.insert(webhookDeliveries).values({
    id,
    endpointId: endpoint.id,
    businessId: endpoint.businessId,
    event,
    payload: JSON.stringify({ id, event, at: now, ...data }),
    createdAt: now,
    nextAttemptAt: now,
  });
  return id;
}

/** Called for every order timeline entry; does nothing for businesses without endpoints. */
export async function enqueueOrderWebhooks(
  db: AppDb,
  orderId: string,
  type: string,
  at: number,
): Promise<void> {
  const event = PUBLISHED[type];
  if (!event) return;
  const endpoints = await db
    .select()
    .from(webhookEndpoints)
    .where(
      eq(
        webhookEndpoints.businessId,
        sql`(select ${orders.businessId} from ${orders} where ${orders.id} = ${orderId})`,
      ),
    )
    .all();
  const interested = endpoints.filter((e) => eventsOf(e).includes(event));
  if (interested.length === 0) return;
  const order = await db.select().from(orders).where(eq(orders.id, orderId)).get();
  if (!order) return;
  for (const endpoint of interested) {
    // A delivery proved by photo and PIN writes two timeline entries: one event is published.
    if (event === 'order.delivered') {
      const sent = await db
        .select({ id: webhookDeliveries.id })
        .from(webhookDeliveries)
        .where(
          and(
            eq(webhookDeliveries.endpointId, endpoint.id),
            eq(webhookDeliveries.event, event),
            sql`json_extract(${webhookDeliveries.payload}, '$.order.id') = ${orderId}`,
          ),
        )
        .get();
      if (sent) continue;
    }
    await queue(
      db,
      endpoint,
      event,
      {
        order: {
          id: order.id,
          number: `R-${order.number}`,
          status: order.status,
          customer: order.customer,
          address: order.address,
          courierId: order.courierId,
          dueAt: order.dueAt,
          failureCode: order.failureCode || null,
          trackPath: order.publicToken ? `/track/${order.publicToken}` : null,
        },
      },
      at,
    );
  }
}

type Fetch = (url: string, init: RequestInit) => Promise<{ status: number }>;

/** Sends one queued delivery and records the outcome. */
async function send(
  db: AppDb,
  env: Env,
  id: string,
  now: number,
  request: Fetch,
): Promise<boolean> {
  const row = await db
    .select({ delivery: webhookDeliveries, endpoint: webhookEndpoints })
    .from(webhookDeliveries)
    .innerJoin(webhookEndpoints, eq(webhookEndpoints.id, webhookDeliveries.endpointId))
    .where(eq(webhookDeliveries.id, id))
    .get();
  if (!row) return false;
  const { delivery, endpoint } = row;
  const claimed = await db
    .update(webhookDeliveries)
    .set({ nextAttemptAt: now + LEASE_MS })
    .where(
      and(
        eq(webhookDeliveries.id, id),
        eq(webhookDeliveries.status, 'pending'),
        lte(webhookDeliveries.nextAttemptAt, now),
      ),
    )
    .returning({ id: webhookDeliveries.id })
    .get();
  if (!claimed) return false;

  let status: number | null = null;
  let error = '';
  if (!webhookUrlAllowed(endpoint.url, env.WEBHOOK_ALLOW_LOCAL === '1')) error = 'url_not_allowed';
  else
    try {
      const response = await request(endpoint.url, {
        method: 'POST',
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          'content-type': 'application/json',
          'user-agent': 'RotaNow-Webhooks/1',
          'x-rotanow-event': delivery.event,
          'x-rotanow-delivery': delivery.id,
          'x-rotanow-signature': await signPayload(
            endpoint.secret,
            Math.floor(now / 1000),
            delivery.payload,
          ),
        },
        body: delivery.payload,
      });
      status = response.status;
      if (status < 200 || status >= 300) error = 'bad_status';
    } catch {
      error = 'unreachable';
    }
  const attempts = delivery.attempts + 1;
  const ok = error === '';
  await db
    .update(webhookDeliveries)
    .set({
      attempts,
      responseStatus: status,
      error,
      lastAttemptAt: now,
      status: ok ? 'ok' : attempts >= MAX_ATTEMPTS ? 'failed' : 'pending',
      nextAttemptAt: now + (BACKOFF[attempts - 1] ?? DAY),
    })
    .where(eq(webhookDeliveries.id, id));
  return ok;
}

/** Sends what is due, oldest first. */
export async function flushWebhooks(
  db: AppDb,
  env: Env,
  now = Date.now(),
  request: Fetch = fetch,
): Promise<void> {
  const due = await db
    .select({ id: webhookDeliveries.id })
    .from(webhookDeliveries)
    .where(and(eq(webhookDeliveries.status, 'pending'), lte(webhookDeliveries.nextAttemptAt, now)))
    .orderBy(asc(webhookDeliveries.createdAt))
    .limit(BATCH)
    .all();
  for (const { id } of due) await send(db, env, id, now, request);
}

export async function listEndpoints(db: AppDb, businessId: string) {
  const endpoints = await db
    .select()
    .from(webhookEndpoints)
    .where(eq(webhookEndpoints.businessId, businessId))
    .orderBy(asc(webhookEndpoints.createdAt))
    .all();
  const result = [];
  for (const endpoint of endpoints) {
    const deliveries = await db
      .select()
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.endpointId, endpoint.id))
      .orderBy(desc(webhookDeliveries.createdAt))
      .limit(10)
      .all();
    result.push({
      id: endpoint.id,
      url: endpoint.url,
      events: eventsOf(endpoint),
      deliveries: deliveries.map((d) => ({
        id: d.id,
        event: d.event,
        status: d.status,
        attempts: d.attempts,
        responseStatus: d.responseStatus,
        error: d.error,
        createdAt: d.createdAt,
      })),
    });
  }
  return result;
}

/** The signing secret is returned here and never again. */
export async function createEndpoint(
  db: AppDb,
  businessId: string,
  input: { url: string; events: WebhookEvent[] },
  now: number,
): Promise<{ id: string; secret: string } | 'limit'> {
  const existing = await db
    .select({ id: webhookEndpoints.id })
    .from(webhookEndpoints)
    .where(eq(webhookEndpoints.businessId, businessId))
    .all();
  if (existing.length >= MAX_ENDPOINTS) return 'limit';
  const id = newId();
  const secret = `whsec_${randomToken(24)}`;
  await db.insert(webhookEndpoints).values({
    id,
    businessId,
    url: input.url,
    secret,
    events: JSON.stringify(input.events),
    createdAt: now,
  });
  return { id, secret };
}

const owned = (db: AppDb, businessId: string, id: string) =>
  db
    .select()
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.id, id), eq(webhookEndpoints.businessId, businessId)))
    .get();

export async function removeEndpoint(db: AppDb, businessId: string, id: string): Promise<boolean> {
  if (!(await owned(db, businessId, id))) return false;
  await db.batch([
    db.delete(webhookDeliveries).where(inArray(webhookDeliveries.endpointId, [id])),
    db.delete(webhookEndpoints).where(eq(webhookEndpoints.id, id)),
  ]);
  return true;
}

/** Sends a signed test event right away and says whether the receiver accepted it. */
export async function pingEndpoint(
  db: AppDb,
  env: Env,
  businessId: string,
  id: string,
  now: number,
): Promise<boolean | null> {
  const endpoint = await owned(db, businessId, id);
  if (!endpoint) return null;
  const delivery = await queue(db, endpoint, PING_EVENT, {}, now);
  return send(db, env, delivery, now, fetch);
}
