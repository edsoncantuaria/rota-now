import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptProposal,
  assign,
  call,
  createTestApp,
  newCourier,
  newOrder,
  signUp,
  type Account,
  type TestApp,
} from '../helpers/app';
import { createOsrmDouble } from '../helpers/osrm-double';

interface Proposal {
  id: string;
  courierId: string;
  orderId: string | null;
  kind: string;
  status: string;
  expiresAt: number;
  createdAt: number;
  proposedByName: string;
  respondedAt: number | null;
  respondedBy: string | null;
  reason: string;
  note: string;
  summary: {
    outcome: string | null;
    stops: { label: string; change: string | null }[];
    removed: { label: string }[];
    distanceDeltaM: number | null;
    estimate: string | null;
  };
}

type Courier = Awaited<ReturnType<typeof newCourier>>;

describe('driver consent for a route in execution', () => {
  let t: TestApp;
  const osrm = createOsrmDouble();
  beforeAll(async () => {
    t = await createTestApp({ OSRM_BASE_URL: `http://127.0.0.1:${await osrm.listen()}` });
  });
  afterAll(async () => {
    await t.dispose();
    await osrm.close();
  });

  const get = <T>(path: string, options: Parameters<typeof call>[3]) =>
    call(t, 'GET', path, options).then((r) => r.json as unknown as T);
  const orderOf = async (account: Account, id: string) =>
    (
      await get<{
        order: { storedStatus: string; courier: { id: string; onRoute: boolean } | null };
      }>(`/api/orders/${id}`, { cookie: account.cookie })
    ).order;
  const proposals = async (account: Account) =>
    (await get<{ proposals: Proposal[] }>('/api/proposals', { cookie: account.cookie })).proposals;
  const waiting = async (courier: Courier) =>
    (await get<{ proposal: Proposal | null }>('/api/courier/route', { token: courier.token }))
      .proposal;
  const step = (courier: Courier, orderId: string, slug: string) =>
    call(t, 'POST', `/api/courier/orders/${orderId}/${slug}`, { token: courier.token });
  const cancel = (account: Account, orderId: string) =>
    call(t, 'POST', `/api/orders/${orderId}/cancel`, { cookie: account.cookie });
  const answer = (courier: Courier, id: string, verb: 'accept' | 'decline', body = {}) =>
    call(t, 'POST', `/api/courier/route/proposals/${id}/${verb}`, { token: courier.token, body });

  /** A business with one driver already collecting a load. */
  async function onTheRoad() {
    const account = await signUp(t);
    const courier = await newCourier(t, account, 'Davi Arantes');
    const order = await newOrder(t, account);
    await assign(t, account, order.id, courier.id);
    await step(courier, order.id, 'pickup');
    return { account, courier, order };
  }

  it('changes a route that has not started without asking', async () => {
    const account = await signUp(t);
    const courier = await newCourier(t, account, 'Lia Campos');
    const order = await newOrder(t, account);
    expect((await assign(t, account, order.id, courier.id)).status).toBe(200);
    expect((await orderOf(account, order.id)).courier).toMatchObject({ onRoute: false });
    expect((await cancel(account, order.id)).status).toBe(200);
    expect((await orderOf(account, order.id)).storedStatus).toBe('canceled');
    expect(await proposals(account)).toEqual([]);
  });

  it('keeps the route until the driver accepts, then applies it and records who decided', async () => {
    const { account, courier, order } = await onTheRoad();
    const extra = await newOrder(t, account, { customer: 'Bruno Lima' });
    const sent = await assign(t, account, extra.id, courier.id);
    expect(sent.status).toBe(202);
    expect(await orderOf(account, extra.id)).toMatchObject({
      storedStatus: 'pending',
      courier: null,
    });
    const proposal = (await waiting(courier))!;
    expect(proposal).toMatchObject({ kind: 'add_order', status: 'pending', orderId: extra.id });
    expect(proposal.proposedByName).toBe('Owner');
    expect(proposal.expiresAt - proposal.createdAt).toBe(10 * 60_000);
    expect(proposal.summary.stops.filter((s) => s.change === 'added')).toHaveLength(2);
    expect(proposal.summary.distanceDeltaM).not.toBeNull();
    expect(proposal.summary.estimate).toBe('streets');
    expect(t.events.some((e) => e.event.type === 'route_proposal')).toBe(true);

    expect((await answer(courier, proposal.id, 'accept')).status).toBe(200);
    expect(await orderOf(account, extra.id)).toMatchObject({
      storedStatus: 'assigned',
      courier: { id: courier.id },
    });
    expect((await orderOf(account, order.id)).storedStatus).toBe('picked_up');
    const [record] = await proposals(account);
    expect(record).toMatchObject({ status: 'accepted', respondedBy: 'driver' });
    expect(record!.respondedAt).toBeGreaterThan(0);
    expect(await waiting(courier)).toBeNull();
  });

  it('applies an accepted change only once', async () => {
    const { account, courier } = await onTheRoad();
    const extra = await newOrder(t, account);
    await assign(t, account, extra.id, courier.id);
    const { id } = (await waiting(courier))!;
    const first = await answer(courier, id, 'accept');
    const again = await answer(courier, id, 'accept');
    expect([first.status, again.status]).toEqual([200, 200]);
    const assigned = await t.db
      .prepare("select count(*) as n from order_events where order_id = ? and type = 'assigned'")
      .bind(extra.id)
      .first<{ n: number }>();
    expect(assigned?.n).toBe(1);
    expect((await answer(courier, id, 'decline')).status).toBe(409);
  });

  it('keeps the route when the driver declines, with the reason on record', async () => {
    const { account, courier, order } = await onTheRoad();
    expect((await cancel(account, order.id)).status).toBe(202);
    const proposal = (await waiting(courier))!;
    expect(proposal.summary).toMatchObject({ outcome: 'canceled' });
    expect(proposal.summary.removed).toHaveLength(1);
    const declined = await answer(courier, proposal.id, 'decline', {
      reason: 'no_capacity',
      note: 'Already on the bridge',
    });
    expect(declined.status).toBe(200);
    expect((await orderOf(account, order.id)).storedStatus).toBe('picked_up');
    expect((await proposals(account))[0]).toMatchObject({
      status: 'declined',
      reason: 'no_capacity',
      note: 'Already on the bridge',
    });
    expect((await answer(courier, proposal.id, 'accept')).status).toBe(409);
    expect((await orderOf(account, order.id)).storedStatus).toBe('picked_up');
  });

  it('lets an unanswered proposal expire and leaves the route as it was', async () => {
    const { account, courier, order } = await onTheRoad();
    await cancel(account, order.id);
    const { id } = (await waiting(courier))!;
    await t.db
      .prepare('update route_proposals set expires_at = ? where id = ?')
      .bind(Date.now() - 1, id)
      .run();
    const late = await answer(courier, id, 'accept');
    expect(late.status).toBe(409);
    expect(late.json).toMatchObject({ error: 'proposal_closed' });
    expect((await orderOf(account, order.id)).storedStatus).toBe('picked_up');
    expect((await proposals(account))[0]).toMatchObject({
      status: 'expired',
      respondedBy: 'system',
    });
  });

  it('never lets an outdated proposal overwrite a newer route', async () => {
    const { account, courier } = await onTheRoad();
    const extra = await newOrder(t, account);
    await assign(t, account, extra.id, courier.id);
    const { id } = (await waiting(courier))!;
    // The load was given to a free driver while this one had not answered.
    const other = await newCourier(t, account, 'Rui Camargo');
    await t.db
      .prepare("update orders set courier_id = ?, status = 'assigned' where id = ?")
      .bind(other.id, extra.id)
      .run();
    const stale = await answer(courier, id, 'accept');
    expect(stale.status).toBe(409);
    expect(stale.json).toMatchObject({ error: 'proposal_stale' });
    expect((await orderOf(account, extra.id)).courier).toMatchObject({ id: other.id });
    expect((await proposals(account))[0]).toMatchObject({ status: 'stale' });
  });

  it('keeps one pending proposal per driver: the newer one replaces the older', async () => {
    const { account, courier } = await onTheRoad();
    const first = await newOrder(t, account);
    const second = await newOrder(t, account);
    await assign(t, account, first.id, courier.id);
    const older = (await waiting(courier))!;
    await assign(t, account, second.id, courier.id);
    expect((await waiting(courier))!.orderId).toBe(second.id);
    expect((await proposals(account)).find((p) => p.id === older.id)?.status).toBe('replaced');
    expect((await answer(courier, older.id, 'accept')).status).toBe(409);
    expect((await orderOf(account, first.id)).courier).toBeNull();
  });

  it('lets the central withdraw a pending proposal', async () => {
    const { account, courier, order } = await onTheRoad();
    await cancel(account, order.id);
    const { id } = (await waiting(courier))!;
    const withdrawn = await call(t, 'POST', `/api/proposals/${id}/cancel`, {
      cookie: account.cookie,
    });
    expect(withdrawn.status).toBe(200);
    expect((await answer(courier, id, 'accept')).status).toBe(409);
    expect((await proposals(account))[0]).toMatchObject({
      status: 'canceled',
      respondedBy: 'Owner',
    });
  });

  it('asks both drivers before a load changes hands between two routes', async () => {
    const { account, courier, order } = await onTheRoad();
    const second = await newCourier(t, account, 'Rui Camargo');
    const own = await newOrder(t, account);
    await assign(t, account, own.id, second.id);
    await step(second, own.id, 'en-route-pickup');
    expect((await assign(t, account, order.id, second.id, courier.id)).status).toBe(202);
    expect((await acceptProposal(t, courier)).status).toBe(200);
    // Released, but it stays with the first driver until the second one agrees.
    expect((await orderOf(account, order.id)).courier).toMatchObject({ id: courier.id });
    expect((await acceptProposal(t, second)).status).toBe(200);
    expect((await orderOf(account, order.id)).courier).toMatchObject({ id: second.id });
  });

  it('proposes a re-optimized plan as one change and applies it whole', async () => {
    const { account, courier, order } = await onTheRoad();
    const extra = await newOrder(t, account);
    const stop = (lat: number, label: string) => ({ lat, lng: -43.18, label });
    const plan = await call(t, 'POST', '/api/routes/plan', {
      cookie: account.cookie,
      body: {
        start: stop(-22.9, 'Start'),
        items: [{ orderId: extra.id, pickup: stop(-22.91, 'A'), dropoff: stop(-22.92, 'B') }],
        save: true,
      },
    });
    const { planId } = plan.json as unknown as { planId: string };
    const sent = await call(t, 'POST', `/api/routes/plans/${planId}/assign`, {
      cookie: account.cookie,
      body: { courierId: courier.id },
    });
    expect(sent.status).toBe(202);
    expect((await orderOf(account, extra.id)).courier).toBeNull();
    const before = await get<{ plan: unknown }>('/api/courier/route', { token: courier.token });
    expect(before.plan).toBeNull();

    expect((await acceptProposal(t, courier)).status).toBe(200);
    expect((await orderOf(account, extra.id)).courier).toMatchObject({ id: courier.id });
    const after = await get<{
      plan: { id: string; status: string; stops: { orderId: string | null }[] };
    }>('/api/courier/route', { token: courier.token });
    // Accepting the change is the acknowledgement, and the load already under way stays on it.
    expect(after.plan).toMatchObject({ id: planId, status: 'acknowledged' });
    expect(after.plan.stops.some((s) => s.orderId === order.id)).toBe(true);
  });

  it('never shows or lets another company answer a proposal', async () => {
    const { account, courier, order } = await onTheRoad();
    await cancel(account, order.id);
    const { id } = (await waiting(courier))!;
    const outsider = await signUp(t);
    const stranger = await newCourier(t, outsider, 'Iago Freitas');
    expect((await answer(stranger, id, 'accept')).status).toBe(404);
    expect((await answer(stranger, id, 'decline')).status).toBe(404);
    expect(await proposals(outsider)).toEqual([]);
    const withdrawn = await call(t, 'POST', `/api/proposals/${id}/cancel`, {
      cookie: outsider.cookie,
    });
    expect(withdrawn.status).toBe(404);
    const colleague = await newCourier(t, account, 'Paula Teixeira');
    expect((await answer(colleague, id, 'accept')).status).toBe(404);
    expect((await orderOf(account, order.id)).storedStatus).toBe('picked_up');
  });

  it('treats a driver between two stops as on the road', async () => {
    const { account, courier, order } = await onTheRoad();
    const next = await newOrder(t, account);
    await assign(t, account, next.id, courier.id);
    expect((await acceptProposal(t, courier)).status).toBe(200);
    expect(
      (
        await call(t, 'POST', `/api/courier/orders/${order.id}/deliver`, {
          token: courier.token,
          body: { code: order.code, receivedBy: 'Sofia' },
        })
      ).status,
    ).toBe(200);
    expect((await cancel(account, next.id)).status).toBe(202);
  });
});
