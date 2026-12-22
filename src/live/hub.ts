import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../env';

/** Event the board receives. Kept small: the board refetches order data on `order`/`courier`. */
export type LiveEvent =
  | { type: 'order'; orderId: string }
  | { type: 'courier'; courierId: string }
  | {
      type: 'position';
      orderIds: string[];
      courierId: string;
      lat: number;
      lng: number;
      at: number;
      battery: number | null;
    };

/**
 * One hub per business. Dispatch boards connect over WebSocket (hibernation API, so an idle
 * board costs nothing); the Worker posts events to /broadcast after each write.
 */
export class LiveHub extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/broadcast' && request.method === 'POST') {
      const message = await request.text();
      for (const socket of this.ctx.getWebSockets()) {
        try {
          socket.send(message);
        } catch {
          socket.close(1011, 'send failed');
        }
      }
      return new Response(null, { status: 204 });
    }
    if (request.headers.get('upgrade') !== 'websocket')
      return new Response('expected websocket', { status: 426 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].send(JSON.stringify({ type: 'hello' }));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): void {
    if (message === 'ping') socket.send('pong');
  }

  webSocketClose(socket: WebSocket, code: number): void {
    socket.close(code === 1005 ? 1000 : code, 'bye');
  }
}
