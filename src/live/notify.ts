import type { Env } from '../env';
import type { LiveEvent } from './hub';

/** Fan-out never blocks or fails a write: the board also refetches when it reconnects. */
export async function notify(env: Env, businessId: string, event: LiveEvent): Promise<void> {
  try {
    const stub = env.LIVE.get(env.LIVE.idFromName(businessId));
    await stub.fetch('https://live.internal/broadcast', {
      method: 'POST',
      body: JSON.stringify(event),
    });
  } catch (error) {
    console.error('live broadcast failed', error);
  }
}

export function openSocket(env: Env, businessId: string, request: Request): Promise<Response> {
  return env.LIVE.get(env.LIVE.idFromName(businessId)).fetch(request);
}
