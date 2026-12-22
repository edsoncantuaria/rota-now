/* Position tracking: GPS, filtered, queued offline, flushed in batches. */
import { post } from '../api.js';
import { createQueue } from '../queue.js';
import { getToken } from './session.js';

const FLUSH_MS = 10000;
/** A fix closer than this to the last stored one is skipped, unless HEARTBEAT_MS has passed. */
const MIN_MOVE_M = 15;
const HEARTBEAT_MS = 30000;

const queue = createQueue(localStorage);

const rad = (d) => (d * Math.PI) / 180;
function distanceM(a, b) {
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
}

async function batteryLevel() {
  try {
    const battery = await navigator.getBattery?.();
    return battery ? Math.round(battery.level * 100) : undefined;
  } catch {
    return undefined;
  }
}

let watchId = null;
let flushTimer = 0;
let lastKept = null;
/** Called with the fix on every kept point and without arguments when the queue size changes. */
let onChange = () => {};

function keep(fix) {
  const now = fix.at;
  if (lastKept && distanceM(lastKept, fix) < MIN_MOVE_M && now - lastKept.at < HEARTBEAT_MS) return;
  lastKept = fix;
  queue.push({
    id: crypto.randomUUID(),
    lat: fix.lat,
    lng: fix.lng,
    accuracy: fix.accuracy,
    at: now,
  });
  onChange(fix);
}

export async function flush() {
  if (queue.size() === 0) return 0;
  const battery = await batteryLevel();
  const sent = await queue.flush((points) =>
    post(
      '/api/courier/positions',
      { points, ...(battery === undefined ? {} : { battery }) },
      { token: getToken() },
    ),
  );
  onChange();
  return sent;
}

export const queued = () => queue.size();

/** Starts sending positions while the courier is on a route. */
export function startTracking({ changed }) {
  stopTracking();
  onChange = changed;
  flushTimer = setInterval(() => flush().catch(() => {}), FLUSH_MS);
  addEventListener('online', onOnline);
  if (!('geolocation' in navigator)) return;
  watchId = navigator.geolocation.watchPosition(
    (pos) =>
      keep({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        at: pos.timestamp,
      }),
    () => onChange(),
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
  );
}

const onOnline = () => flush().catch(() => {});

export function stopTracking() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  clearInterval(flushTimer);
  removeEventListener('online', onOnline);
  lastKept = null;
}
