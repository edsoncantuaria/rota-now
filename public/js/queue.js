/* Offline position queue of the courier app: persists points, flushes in order, never sends one twice. */
const MAX_POINTS = 1000;
const BATCH = 50;
const KEY = 'rodek.queue';

/** storage: anything with getItem/setItem (localStorage in the browser, a Map-like in tests). */
export function createQueue(storage, key = KEY) {
  const read = () => {
    try {
      return JSON.parse(storage.getItem(key) ?? '[]');
    } catch {
      return [];
    }
  };
  const write = (points) => storage.setItem(key, JSON.stringify(points));

  return {
    /** Adds a point; the oldest ones go first when the device has been offline for very long. */
    push(point) {
      const points = read();
      if (points.some((p) => p.id === point.id)) return points.length;
      points.push(point);
      write(points.slice(-MAX_POINTS));
      return Math.min(points.length, MAX_POINTS);
    },
    size: () => read().length,
    /**
     * Sends batches through `send(points)` (resolves when the server accepted them).
     * Stops at the first failure and keeps what was not confirmed. Returns how many were sent.
     */
    async flush(send) {
      let sent = 0;
      for (let points = read(); points.length > 0; points = read()) {
        const batch = points.slice(0, BATCH);
        try {
          await send(batch);
        } catch {
          return sent;
        }
        const ids = new Set(batch.map((p) => p.id));
        write(read().filter((p) => !ids.has(p.id)));
        sent += batch.length;
      }
      return sent;
    },
    clear: () => write([]),
  };
}
