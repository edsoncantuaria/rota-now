import type { Env } from '../env';
import type { LiveChannel, LiveEvent, LiveTarget } from './hub';

/** Fan-out never blocks or fails a write: the board also refetches when it reconnects. */
export async function notify(
  env: Env,
  businessId: string,
  event: LiveEvent,
  target?: LiveTarget,
): Promise<void> {
  try {
    const stub = env.LIVE.get(env.LIVE.idFromName(businessId));
    const body = target ? JSON.stringify({ ...event, _target: target }) : JSON.stringify(event);
    await stub.fetch('https://live.internal/broadcast', { method: 'POST', body });
  } catch (error) {
    console.error('live broadcast failed', error);
  }
}

export function openSocket(
  env: Env,
  businessId: string,
  request: Request,
  channel: { channel: LiveChannel; courierId?: string; orderId?: string } = { channel: 'dispatch' },
): Promise<Response> {
  const url = new URL(request.url);
  url.pathname = '/socket';
  url.search = '';
  url.searchParams.set('channel', channel.channel);
  if (channel.courierId) url.searchParams.set('courierId', channel.courierId);
  if (channel.orderId) url.searchParams.set('orderId', channel.orderId);
  return env.LIVE.get(env.LIVE.idFromName(businessId)).fetch(
    new Request(url.toString(), request),
  );
}
