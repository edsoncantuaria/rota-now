import { Hono, type Context } from 'hono';
import { requireCourier } from '../auth/courier';
import { labelsFor } from '../services/labels';
import { labelOptions } from './labels';
import { authMax } from '../auth/service';
import {
  chatInput,
  checkinInput,
  courierHistoryQuery,
  offSiteInput,
  declineInput,
  deliverInput,
  enrollInput,
  failInput,
  issueInput,
  planAckInput,
  podInput,
  positionsInput,
  routePlanInput,
  sharingInput,
} from '../domain/validation';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { notify, openSocket } from '../live/notify';
import { allow } from '../lib/rate-limit';
import { reportDetour } from '../risk/detours';
import { syncIfStale } from '../risk/on-demand';
import { riskRoute } from '../risk/route';
import { detourInput, parseBBox, riskRouteInput } from '../risk/validation';
import { scoredArea } from '../risk/zones';
import { resolveOrderAlerts } from '../services/alerts';
import {
  chatContent,
  chatEventDetail,
  listMessages,
  markRead,
  messageAudio,
  sendMessage,
  threadByOrderForCourier,
  unreadCount,
} from '../services/chat';
import { deliver, courierHome, pickUp, setSharing } from '../services/courier-flow';
import { deliveryBlocked, inspectCheckin, type GpsContext } from '../services/gps';
import { ENROLL_LIMIT, enrollCourier, leave } from '../services/couriers';
import { courierView } from '../services/courier-view';
import { courierHistoryFor } from '../services/courier-history';
import { mutationIdFrom, withIdempotency } from '../services/idempotency';
import { createOccurrence } from '../services/occurrences';
import { recordEvent, transitionOrder } from '../services/orders';
import { pendingFor, sweep } from '../services/proposals';
import { answerProposal } from '../services/route-changes';
import { acknowledgePlan, buildPlan, courierAssignedPlan } from '../services/planning';
import {
  geocodeConfig,
  knownProvider,
  reverseAddress,
  searchAddress,
  suggestAddress,
} from '../services/geocode';
import { lookupCep } from '../services/cep';
import { submitPod } from '../services/pod';
import { POSITION_LIMIT, ingestPositions } from '../services/positions';
import { pushTrackingOrder } from '../services/tracking';
import { clientIp, inBackground, readBody, readJson, revalidated } from './http';
import { ipGeo } from './ip-geo';
import { routeFromQuery } from './planning';

export const courierAppRoutes = new Hono<AppBindings>();
type CourierContext = Context<AppBindings>;

const reply = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

/** Enrolment is the only unauthenticated courier route: invite + explicit consent in, device token out. */
courierAppRoutes.post('/enroll', async (c) => {
  const body = await readBody(c, enrollInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env);
  const now = Date.now();
  if (
    !(await allow(
      db,
      {
        key: `enroll:${clientIp(c)}`,
        ...ENROLL_LIMIT,
        max: Math.max(ENROLL_LIMIT.max, authMax(c.env)),
      },
      now,
    ))
  )
    return c.json({ error: 'too_many_attempts' }, 429);
  const result = await enrollCourier(db, body.data, now);
  if ('error' in result) return c.json({ error: `${result.error}_invite` }, 400);
  const { businessId, ...credential } = result;
  await notify(c.env, businessId, { type: 'courier', courierId: result.courierId });
  return c.json(credential, 201);
});

courierAppRoutes.use('*', requireCourier);

courierAppRoutes.get('/me', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const view = await courierView(getDb(c.env), courierId, businessId, Date.now());
  return view ? c.json(view) : c.json({ error: 'not_found' }, 404);
});

courierAppRoutes.post('/positions', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const body = await readBody(c, positionsInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env);
  const now = Date.now();
  const headerMutation = c.req.header('x-client-mutation-id');
  const mutationId = mutationIdFrom(headerMutation, body.data);
  const result = await withIdempotency(
    db,
    businessId,
    courierId,
    mutationId,
    async () => {
      const home = await courierHome(db, courierId, now);
      if (!home?.courier.sharing) return { status: 409, body: { error: 'sharing_paused' } };
      if (!(await allow(db, { key: `positions:${courierId}`, ...POSITION_LIMIT }, now)))
        return { status: 429, body: { error: 'too_many_requests' } };
      const ingested = await ingestPositions(
        db,
        c.env,
        courierId,
        businessId,
        body.data.points,
        body.data.battery,
        now,
        ipGeo(c.req, c.env),
      );
      if (ingested.last) {
        await notify(c.env, businessId, {
          type: 'position',
          orderIds: ingested.orderIds,
          courierId,
          lat: ingested.last.lat,
          lng: ingested.last.lng,
          at: ingested.last.at,
          speedKmh: ingested.last.speedKmh,
          heading: ingested.last.heading,
          battery: body.data.battery ?? null,
        });
      }
      return {
        status: 200,
        body: {
          accepted: ingested.accepted,
          duplicates: ingested.duplicates,
          ignored: ingested.ignored,
        },
      };
    },
    now,
  );
  return reply(result.status, result.body);
});

courierAppRoutes.post('/sharing', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const body = await readBody(c, sharingInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env);
  const now = Date.now();
  const result = await withIdempotency(
    db,
    businessId,
    courierId,
    mutationIdFrom(c.req.header('x-client-mutation-id'), body.data),
    async () => {
      await setSharing(db, courierId, body.data.sharing, now);
      await notify(c.env, businessId, { type: 'courier', courierId });
      return { status: 200, body: { ok: true } };
    },
    now,
  );
  return reply(result.status, result.body);
});

courierAppRoutes.post('/leave', async (c) => {
  const { courierId, businessId } = c.get('courier');
  await leave(getDb(c.env), courierId, businessId, Date.now());
  await notify(c.env, businessId, { type: 'courier', courierId });
  return c.json({ ok: true });
});

const AUDIO_STATUS = { invalid_audio: 415, audio_too_large: 413 } as const;
const STATUS = { not_found: 404, invalid_state: 409, conflict: 409 } as const;

/** Anti-fraud context of this courier request. */
const gpsContext = (c: CourierContext, now: number): GpsContext => ({
  db: getDb(c.env),
  env: c.env,
  ...c.get('courier'),
  ip: ipGeo(c.req, c.env),
  now,
});

/** Check-ins may send where the device was; an empty body is still accepted. */
async function recordCheckin(c: CourierContext, now: number): Promise<void> {
  const parsed = checkinInput.safeParse(await readJson(c));
  if (parsed.success)
    await inspectCheckin(
      gpsContext(c, now),
      { ...parsed.data, at: parsed.data.capturedAt ?? now },
      'checkin',
    );
}

courierAppRoutes.post('/orders/:id/pickup', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const id = c.req.param('id');
  const db = getDb(c.env);
  const now = Date.now();
  await recordCheckin(c, now);
  const flags = offSiteInput.safeParse((await readJson(c)) ?? {});
  const result = await withIdempotency(
    db,
    businessId,
    courierId,
    mutationIdFrom(c.req.header('x-client-mutation-id'), undefined),
    async () => {
      const outcome = await pickUp(db, courierId, id, now);
      if (outcome !== 'ok') return { status: STATUS[outcome], body: { error: outcome } };
      const away = flags.success ? flags.data : {};
      if (away.offSite || away.locationUnavailable)
        await recordEvent(db, id, 'pickup_offsite', now, {
          courierId,
          detail: away.locationUnavailable ? 'location_unavailable' : `${away.distanceM ?? 0} m`,
        });
      await notify(c.env, businessId, { type: 'order', orderId: id });
      await pushTrackingOrder(db, c.env, id, now);
      return { status: 200, body: { ok: true } };
    },
    now,
  );
  return reply(result.status, result.body);
});

courierAppRoutes.post('/orders/:id/deliver', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const body = await readBody(c, deliverInput);
  if ('response' in body) return body.response;
  const id = c.req.param('id');
  const db = getDb(c.env);
  const now = Date.now();
  // Outside the idempotency cache: the same mutation may succeed once the mock app is off.
  if (await deliveryBlocked(gpsContext(c, now), body.data))
    return c.json({ error: 'mock_gps' }, 409);
  const result = await withIdempotency(
    db,
    businessId,
    courierId,
    mutationIdFrom(c.req.header('x-client-mutation-id'), body.data),
    async () => {
      const outcome = await deliver(db, courierId, id, body.data, now);
      if (outcome.ok) {
        await notify(c.env, businessId, { type: 'order', orderId: id });
        await resolveOrderAlerts(db, businessId, id, now);
        await pushTrackingOrder(db, c.env, id, now);
        return { status: 200, body: { ok: true } };
      }
      await notify(c.env, businessId, { type: 'order', orderId: id });
      if (outcome.error === 'wrong_code')
        return {
          status: 422,
          body: { error: 'wrong_code', attemptsLeft: outcome.attemptsLeft },
        };
      return {
        status: outcome.error === 'locked' ? 423 : STATUS[outcome.error],
        body: { error: outcome.error },
      };
    },
    now,
  );
  return reply(result.status, result.body);
});

courierAppRoutes.post('/orders/:id/pod', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const body = await readBody(c, podInput);
  if ('response' in body) return body.response;
  const id = c.req.param('id');
  const db = getDb(c.env);
  const now = Date.now();
  if (await deliveryBlocked(gpsContext(c, now), { ...body.data, at: body.data.capturedAt ?? now }))
    return c.json({ error: 'mock_gps' }, 409);
  const result = await withIdempotency(
    db,
    businessId,
    courierId,
    mutationIdFrom(c.req.header('x-client-mutation-id'), body.data),
    async () => {
      const outcome = await submitPod(db, c.env, courierId, id, body.data, now);
      if (outcome.ok) {
        await notify(c.env, businessId, { type: 'order', orderId: id });
        await notify(c.env, businessId, { type: 'pod', courierId, orderId: id });
        await resolveOrderAlerts(db, businessId, id, now);
        await pushTrackingOrder(db, c.env, id, now);
        return { status: 200, body: { ok: true } };
      }
      await notify(c.env, businessId, { type: 'order', orderId: id });
      if (outcome.error === 'wrong_pin')
        return { status: 422, body: { error: 'wrong_pin', attemptsLeft: outcome.attemptsLeft } };
      const status =
        outcome.error === 'not_found'
          ? 404
          : outcome.error === 'locked'
            ? 423
            : outcome.error === 'invalid_photo' || outcome.error === 'invalid_signature'
              ? 415
              : 409;
      return { status, body: { error: outcome.error } };
    },
    now,
  );
  return reply(result.status, result.body);
});

const TRANSITIONS: Record<string, 'en_route_pickup' | 'en_route_dropoff' | 'arrived'> = {
  'en-route-pickup': 'en_route_pickup',
  'en-route-dropoff': 'en_route_dropoff',
  arrive: 'arrived',
};

for (const [slug, target] of Object.entries(TRANSITIONS)) {
  courierAppRoutes.post(`/orders/:id/${slug}`, async (c) => {
    const { courierId, businessId } = c.get('courier');
    const id = c.req.param('id');
    const db = getDb(c.env);
    const now = Date.now();
    await recordCheckin(c, now);
    const result = await withIdempotency(
      db,
      businessId,
      courierId,
      mutationIdFrom(c.req.header('x-client-mutation-id'), undefined),
      async () => {
        const outcome = await transitionOrder(db, businessId, id, { to: target }, now, {
          courierId,
        });
        if (outcome !== 'ok') return { status: STATUS[outcome], body: { error: outcome } };
        await notify(c.env, businessId, { type: 'order', orderId: id });
        await pushTrackingOrder(db, c.env, id, now);
        return { status: 200, body: { ok: true } };
      },
      now,
    );
    return reply(result.status, result.body);
  });
}

courierAppRoutes.post('/orders/:id/fail', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const body = await readBody(c, failInput);
  if ('response' in body) return body.response;
  const id = c.req.param('id');
  const db = getDb(c.env);
  const now = Date.now();
  const result = await withIdempotency(
    db,
    businessId,
    courierId,
    mutationIdFrom(c.req.header('x-client-mutation-id'), body.data),
    async () => {
      const outcome = await transitionOrder(
        db,
        businessId,
        id,
        { to: 'failed', reason: body.data.reason, code: body.data.code },
        now,
        { courierId },
      );
      if (outcome !== 'ok') return { status: STATUS[outcome], body: { error: outcome } };
      await notify(c.env, businessId, { type: 'order', orderId: id });
      await resolveOrderAlerts(db, businessId, id, now);
      await pushTrackingOrder(db, c.env, id, now);
      return { status: 200, body: { ok: true } };
    },
    now,
  );
  return reply(result.status, result.body);
});

courierAppRoutes.post('/orders/:id/issue', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const body = await readBody(c, issueInput);
  if ('response' in body) return body.response;
  const id = c.req.param('id');
  const db = getDb(c.env);
  const now = Date.now();
  const result = await withIdempotency(
    db,
    businessId,
    courierId,
    mutationIdFrom(c.req.header('x-client-mutation-id'), body.data),
    async () => {
      const outcome = await createOccurrence(db, c.env, courierId, id, body.data, now);
      if (!outcome.ok)
        return {
          status:
            outcome.error === 'not_found' ? 404 : outcome.error === 'invalid_photo' ? 415 : 409,
          body: { error: outcome.error },
        };
      await notify(c.env, businessId, { type: 'order', orderId: id });
      await notify(c.env, businessId, {
        type: 'occurrence',
        courierId,
        orderId: id,
        occurrenceId: outcome.id,
      });
      return { status: 200, body: { ok: true, id: outcome.id } };
    },
    now,
  );
  return reply(result.status, result.body);
});

courierAppRoutes.get('/orders/:id/messages', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const db = getDb(c.env);
  const thread = await threadByOrderForCourier(db, courierId, c.req.param('id'), businessId);
  if (!thread) return c.json({ error: 'not_found' }, 404);
  const now = Date.now();
  return c.json({
    messages: await listMessages(db, thread, now),
    unread: await unreadCount(db, thread, 'courier', now),
  });
});

courierAppRoutes.post('/orders/:id/messages', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const body = await readBody(c, chatInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env);
  const id = c.req.param('id');
  const thread = await threadByOrderForCourier(db, courierId, id, businessId);
  if (!thread) return c.json({ error: 'not_found' }, 404);
  const content = chatContent(body.data);
  if ('error' in content) return c.json(content, AUDIO_STATUS[content.error]);
  const now = Date.now();
  const result = await withIdempotency(
    db,
    businessId,
    courierId,
    mutationIdFrom(c.req.header('x-client-mutation-id'), body.data),
    async () => {
      const message = await sendMessage(db, thread, { sender: 'courier', content }, now);
      await recordEvent(db, id, 'chat', now, {
        courierId,
        detail: chatEventDetail('courier', content),
      });
      await notify(
        c.env,
        businessId,
        {
          type: 'chat',
          courierId,
          orderId: id,
          message: message as unknown as Record<string, unknown>,
        },
        { channels: ['dispatch', 'courier'], courierId },
      );
      return { status: 201, body: { message } };
    },
    now,
  );
  return reply(result.status, result.body);
});

courierAppRoutes.post('/orders/:id/messages/read', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const db = getDb(c.env);
  const thread = await threadByOrderForCourier(db, courierId, c.req.param('id'), businessId);
  if (!thread) return c.json({ error: 'not_found' }, 404);
  const marked = await markRead(db, thread, 'courier', Date.now());
  return c.json({ marked });
});

courierAppRoutes.get('/messages', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const db = getDb(c.env);
  const thread = { businessId, courierId, orderId: null };
  const now = Date.now();
  return c.json({
    messages: await listMessages(db, thread, now),
    unread: await unreadCount(db, thread, 'courier', now),
  });
});

courierAppRoutes.get('/messages/:messageId/audio', async (c) => {
  const audio = await messageAudio(
    getDb(c.env),
    c.get('courier'),
    c.req.param('messageId'),
    Date.now(),
  );
  return audio ?? c.json({ error: 'not_found' }, 404);
});

courierAppRoutes.get('/history', async (c) => {
  const parsed = courierHistoryQuery.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: 'invalid_data' }, 400);
  return c.json(await courierHistoryFor(getDb(c.env), c.get('courier'), parsed.data, Date.now()));
});

courierAppRoutes.post('/messages', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const body = await readBody(c, chatInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env);
  const now = Date.now();
  const thread = { businessId, courierId, orderId: null };
  const content = chatContent(body.data);
  if ('error' in content) return c.json(content, AUDIO_STATUS[content.error]);
  const result = await withIdempotency(
    db,
    businessId,
    courierId,
    mutationIdFrom(c.req.header('x-client-mutation-id'), body.data),
    async () => {
      const message = await sendMessage(db, thread, { sender: 'courier', content }, now);
      await notify(
        c.env,
        businessId,
        {
          type: 'chat',
          courierId,
          orderId: null,
          message: message as unknown as Record<string, unknown>,
        },
        { channels: ['dispatch', 'courier'], courierId },
      );
      return { status: 201, body: { message } };
    },
    now,
  );
  return reply(result.status, result.body);
});

courierAppRoutes.post('/messages/read', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const marked = await markRead(
    getDb(c.env),
    { businessId, courierId, orderId: null },
    'courier',
    Date.now(),
  );
  return c.json({ marked });
});

courierAppRoutes.get('/route', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const db = getDb(c.env);
  await sweep(db, c.env, businessId, Date.now());
  return c.json({
    plan: await courierAssignedPlan(db, businessId, courierId),
    // A change the central wants to make to this route, still waiting for the driver.
    proposal: await pendingFor(db, businessId, courierId),
  });
});

const ANSWER_STATUS = { not_found: 404, proposal_closed: 409, proposal_stale: 409 } as const;

courierAppRoutes.post('/route/proposals/:id/accept', async (c) => {
  const result = await answerProposal(
    getDb(c.env),
    c.env,
    c.get('courier'),
    c.req.param('id'),
    { accept: true },
    Date.now(),
  );
  return result === 'ok' ? c.json({ ok: true }) : c.json({ error: result }, ANSWER_STATUS[result]);
});

courierAppRoutes.post('/route/proposals/:id/decline', async (c) => {
  const body = await readBody(c, declineInput);
  if ('response' in body) return body.response;
  const result = await answerProposal(
    getDb(c.env),
    c.env,
    c.get('courier'),
    c.req.param('id'),
    { accept: false, reason: body.data.reason ?? '', note: body.data.note ?? '' },
    Date.now(),
  );
  return result === 'ok' ? c.json({ ok: true }) : c.json({ error: result }, ANSWER_STATUS[result]);
});

courierAppRoutes.post('/route/ack', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const body = await readBody(c, planAckInput);
  if ('response' in body) return body.response;
  const result = await acknowledgePlan(
    getDb(c.env),
    c.env,
    businessId,
    courierId,
    body.data.planId,
    Date.now(),
  );
  if (result !== 'ok') return c.json({ error: result }, result === 'not_found' ? 404 : 409);
  return c.json({ ok: true });
});

courierAppRoutes.get('/route/preview', async (c) => {
  const parsed = await routeFromQuery(c);
  if ('error' in parsed) return c.json({ error: parsed.error }, 400);
  return c.json(parsed.result);
});

/** The courier app plans its own route with the same PDPTW solver as the dispatcher. */
courierAppRoutes.post('/route/plan', async (c) => {
  const { courierId } = c.get('courier');
  const body = await readBody(c, routePlanInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env);
  const now = Date.now();
  if (!(await allow(db, { key: `courier-plan:${courierId}`, max: 20, windowMs: 60_000 }, now)))
    return c.json({ error: 'too_many_attempts' }, 429);
  const computed = await buildPlan(c.env, { ...body.data, save: false }, now);
  if (!computed.ok)
    return c.json({ error: computed.error }, computed.error === 'geocode_failed' ? 502 : 400);
  return c.json(computed.result);
});

courierAppRoutes.get('/geocode', async (c) => {
  const { courierId } = c.get('courier');
  const config = geocodeConfig(c.env);
  if (!knownProvider(config.provider)) return c.json({ error: 'geocode_unconfigured' }, 503);
  const query = (c.req.query('q') ?? '').trim();
  if (query.length < 4 || query.length > 120) return c.json({ error: 'invalid_data' }, 400);
  const db = getDb(c.env);
  const suggest = c.req.query('suggest') === '1';
  // Type-ahead has its own, larger budget, as on the dispatch board.
  const limit = suggest
    ? { key: `courier-suggest:${courierId}`, max: 90 }
    : { key: `courier-geocode:${courierId}`, max: 30 };
  if (!(await allow(db, { ...limit, windowMs: 60_000 }, Date.now())))
    return c.json({ error: 'too_many_attempts' }, 429);
  const results = await (suggest ? suggestAddress : searchAddress)(config, query);
  if (results === null) return c.json({ error: 'geocode_failed' }, 502);
  return c.json({ results });
});

courierAppRoutes.get('/geocode/reverse', async (c) => {
  const { courierId } = c.get('courier');
  const config = geocodeConfig(c.env);
  if (!knownProvider(config.provider)) return c.json({ error: 'geocode_unconfigured' }, 503);
  const lat = Number(c.req.query('lat') || NaN);
  const lng = Number(c.req.query('lng') || NaN);
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return c.json({ error: 'invalid_data' }, 400);
  const limit = { key: `courier-reverse:${courierId}`, max: 30, windowMs: 60_000 };
  if (!(await allow(getDb(c.env), limit, Date.now())))
    return c.json({ error: 'too_many_attempts' }, 429);
  const results = await reverseAddress(config, lat, lng);
  if (results === null) return c.json({ error: 'geocode_failed' }, 502);
  return c.json({ results });
});

courierAppRoutes.get('/cep', async (c) => {
  const { courierId } = c.get('courier');
  const cep = (c.req.query('cep') ?? '').trim();
  if (!/^\d{5}-?\d{3}$/.test(cep)) return c.json({ error: 'invalid_data' }, 400);
  const limit = { key: `courier-cep:${courierId}`, max: 60, windowMs: 60_000 };
  if (!(await allow(getDb(c.env), limit, Date.now())))
    return c.json({ error: 'too_many_attempts' }, 429);
  const found = await lookupCep(geocodeConfig(c.env), cep);
  if (found.ok) return c.json(found.address);
  return c.json({ error: found.error }, found.error === 'cep_not_found' ? 404 : 502);
});

courierAppRoutes.post('/detours', async (c) => {
  const auth = c.get('courier');
  const body = await readBody(c, detourInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env);
  const now = Date.now();
  if (!(await allow(db, { key: `detour:${auth.courierId}`, max: 30, windowMs: 600_000 }, now)))
    return c.json({ error: 'too_many_attempts' }, 429);
  const result = await reportDetour(db, c.env, auth, body.data, now);
  return c.json({ ok: true, ...result }, result.duplicate ? 200 : 201);
});

courierAppRoutes.post('/routes/risk', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const body = await readBody(c, riskRouteInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env);
  const now = Date.now();
  if (!(await allow(db, { key: `courier-risk:${courierId}`, max: 20, windowMs: 60_000 }, now)))
    return c.json({ error: 'too_many_attempts' }, 429);
  const result = await riskRoute(
    db,
    c.env,
    { businessId, requestedBy: `courier:${courierId}` },
    body.data,
    now,
    (work) => inBackground(c, work),
  );
  inBackground(c, syncIfStale(db, c.env, now));
  return result ? c.json(result) : c.json({ error: 'routing_unavailable' }, 502);
});

courierAppRoutes.get('/risk/zones', async (c) => {
  const { businessId } = c.get('courier');
  const box = parseBBox(c.req.query('bbox'));
  if (!box) return c.json({ error: 'invalid_data' }, 400);
  const db = getDb(c.env);
  const now = Date.now();
  const zones = await scoredArea(db, c.env, businessId, box, now, (work) => inBackground(c, work));
  inBackground(c, syncIfStale(db, c.env, now));
  // Districts with no alert are sent too: the map shows where there is data, not only alerts.
  const shown = zones.filter((z) => z.band !== 'free' || z.kind === 'cisp');
  return revalidated(c, { generatedAt: now, zones: shown }, shown);
});

courierAppRoutes.get('/live', (c) => {
  if (c.req.header('upgrade') !== 'websocket') return c.json({ error: 'websocket_required' }, 426);
  const { courierId, businessId } = c.get('courier');
  return openSocket(c.env, businessId, c.req.raw, { channel: 'courier', courierId });
});

/** The label of a load this driver is carrying, for the app to print. */
courierAppRoutes.get('/orders/:id/label', async (c) => {
  const { courierId, businessId } = c.get('courier');
  const parsed = labelOptions.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: 'invalid_data' }, 400);
  const labels = await labelsFor(getDb(c.env), businessId, { courierId }, parsed.data);
  const label = labels.find((l) => l.orderId === c.req.param('id'));
  return label ? c.json({ labels: [label] }) : c.json({ error: 'not_found' }, 404);
});
