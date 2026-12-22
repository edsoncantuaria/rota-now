import { useEffect, useRef, useState } from 'react';

export type LiveState = 'connecting' | 'live' | 'offline';

/**
 * Keeps one LiveHub socket open with backoff reconnection. `refresh` runs on every
 * (re)connection and, while the socket is down, every 8 seconds as polling fallback.
 */
export function useLive(
  path: string | null,
  onEvent: (event: Record<string, unknown> & { type: string }) => void,
  refresh: () => void,
): LiveState {
  const [state, setState] = useState<LiveState>('connecting');
  const handler = useRef(onEvent);
  const reload = useRef(refresh);
  handler.current = onEvent;
  reload.current = refresh;

  useEffect(() => {
    if (!path) return;
    let socket: WebSocket | null = null;
    let closed = false;
    let attempts = 0;
    let retry = 0;
    let ping = 0;
    let poll = 0;
    const startPolling = () => {
      if (!poll) poll = window.setInterval(() => reload.current(), 8000);
    };
    const connect = () => {
      const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${path}`;
      socket = new WebSocket(url);
      socket.onopen = () => {
        attempts = 0;
        window.clearInterval(poll);
        poll = 0;
        setState('live');
        reload.current();
        ping = window.setInterval(() => socket?.send('ping'), 25_000);
      };
      socket.onmessage = (message) => {
        if (typeof message.data !== 'string' || message.data === 'pong') return;
        try {
          handler.current(JSON.parse(message.data) as Record<string, unknown> & { type: string });
        } catch {
          // A malformed frame is ignored; the next refresh reconciles.
        }
      };
      socket.onclose = () => {
        window.clearInterval(ping);
        if (closed) return;
        setState('offline');
        startPolling();
        attempts += 1;
        retry = window.setTimeout(connect, Math.min(15_000, 500 * 2 ** attempts));
      };
    };
    connect();
    return () => {
      closed = true;
      window.clearTimeout(retry);
      window.clearInterval(ping);
      window.clearInterval(poll);
      socket?.close();
    };
  }, [path]);

  return state;
}
