/* WebSocket client for the dispatch board: reconnects with backoff and reports its state to the UI. */
const PING_MS = 25000;
const BACKOFF = [1000, 2000, 4000, 8000, 15000];

/** onState('connecting' | 'on' | 'off'); onEvent(parsed JSON). Returns { retry, close }. */
export function connectLive({ onEvent, onState, url = '/api/live' }) {
  let socket = null;
  let attempt = 0;
  let timer = 0;
  let pinger = 0;
  let closed = false;

  const open = () => {
    onState('connecting');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    socket = new WebSocket(`${proto}://${location.host}${url}`);
    socket.addEventListener('open', () => {
      attempt = 0;
      onState('on');
      pinger = setInterval(
        () => socket?.readyState === WebSocket.OPEN && socket.send('ping'),
        PING_MS,
      );
    });
    socket.addEventListener('message', (e) => {
      if (e.data === 'pong') return;
      try {
        onEvent(JSON.parse(e.data));
      } catch {
        // A malformed frame is ignored: the next event or the reconnect refetch brings the board back in sync.
      }
    });
    socket.addEventListener('close', () => {
      clearInterval(pinger);
      onState('off');
      if (closed) return;
      timer = setTimeout(open, BACKOFF[Math.min(attempt, BACKOFF.length - 1)]);
      attempt += 1;
    });
  };
  open();
  return {
    retry() {
      clearTimeout(timer);
      socket?.close();
      attempt = 0;
      open();
    },
    close() {
      closed = true;
      clearTimeout(timer);
      clearInterval(pinger);
      socket?.close();
    },
  };
}
