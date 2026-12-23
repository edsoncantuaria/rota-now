import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../env';

/** Event the board receives. Kept small: the board refetches order data on `order`/`courier`. */
export type LiveEvent =
  | { type: 'order'; orderId: string }
  /** Zones or live events changed: the board refetches the risk layer. */
  | { type: 'risk' }
  | { type: 'courier'; courierId: string }
  /** The company changed what this driver's app may do. */
  | { type: 'credential'; courierId: string; state: string }
  | {
      type: 'position';
      orderIds: string[];
      courierId: string;
      lat: number;
      lng: number;
      at: number;
      speedKmh: number | null;
      heading: number | null;
      battery: number | null;
    }
  | {
      type: 'geofence';
      orderId: string;
      courierId: string;
      kind: 'arrived_pickup' | 'arrived_dropoff';
      lat: number;
      lng: number;
      at: number;
    }
  | { type: 'alert'; alert: Record<string, unknown> }
  | { type: 'alert_update'; alert: Record<string, unknown> }
  | { type: 'chat'; courierId: string; orderId: string | null; message: Record<string, unknown> }
  | { type: 'occurrence'; courierId: string; orderId: string; occurrenceId: string }
  | { type: 'pod'; courierId: string; orderId: string }
  | {
      type: 'assignment';
      courierId: string;
      planId: string;
      stops: Record<string, unknown>[];
      assignedAt: number;
    }
  | { type: 'route_reordered'; courierId: string; planId: string; stops: Record<string, unknown>[] }
  /** A change proposed for a route in execution was created or answered. */
  | { type: 'route_proposal'; courierId: string; proposalId: string; status: string }
  | { type: 'route_ack'; courierId: string; planId: string; acknowledgedAt: number }
  | { type: 'order_assigned'; courierId: string; orderId: string; assignedAt: number }
  | { type: 'order_canceled'; courierId: string; orderId: string }
  | { type: 'tracking'; orderId: string; snapshot: Record<string, unknown> };

export type LiveChannel = 'dispatch' | 'courier' | 'tracking';

export interface LiveTarget {
  channels: LiveChannel[];
  courierId?: string;
  orderId?: string;
}

interface Envelope {
  _target?: LiveTarget;
}

/**
 * One hub per business. WebSockets carry a channel tag: dispatch boards (session), one
 * courier device (device token) and public tracking sockets (one order's public token).
 */
export class LiveHub extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/broadcast' && request.method === 'POST') {
      const message = await request.text();
      let target: LiveTarget | undefined;
      let ended = false;
      try {
        const parsed = JSON.parse(message) as Envelope & { type?: string; state?: string };
        target = parsed._target;
        ended = parsed.type === 'credential' && parsed.state !== 'active';
      } catch {
        target = undefined;
      }
      const channels: LiveChannel[] = target?.channels ?? ['dispatch'];
      for (const socket of this.ctx.getWebSockets()) {
        const tags = this.ctx.getTags(socket);
        const match = tags.some((tag) => {
          if (tag === 'dispatch') return channels.includes('dispatch');
          if (tag.startsWith('courier:'))
            return channels.includes('courier') && tag === `courier:${target?.courierId ?? ''}`;
          if (tag.startsWith('track:'))
            return channels.includes('tracking') && tag === `track:${target?.orderId ?? ''}`;
          return false;
        });
        if (!match) continue;
        try {
          socket.send(message);
          if (ended) socket.close(4001, 'credential');
        } catch {
          socket.close(1011, 'send failed');
        }
      }
      return new Response(null, { status: 204 });
    }
    if (request.headers.get('upgrade') !== 'websocket')
      return new Response('expected websocket', { status: 426 });
    const channel = url.searchParams.get('channel') ?? 'dispatch';
    let tag = 'dispatch';
    if (channel === 'courier') tag = `courier:${url.searchParams.get('courierId') ?? ''}`;
    if (channel === 'tracking') tag = `track:${url.searchParams.get('orderId') ?? ''}`;
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1], [tag]);
    pair[1].send(JSON.stringify({ type: 'hello', channel }));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): void {
    if (message === 'ping') {
      socket.send('pong');
      return;
    }
    if (typeof message !== 'string') return;
    try {
      const parsed = JSON.parse(message) as { type?: string };
      if (parsed.type === 'ping') socket.send(JSON.stringify({ type: 'pong' }));
    } catch {
      // Ignore malformed frames.
    }
  }

  webSocketClose(socket: WebSocket, code: number): void {
    socket.close(code === 1005 ? 1000 : code, 'bye');
  }
}
