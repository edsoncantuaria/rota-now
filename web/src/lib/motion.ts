/* What can honestly be said about a driver's movement, from the last position received. */
import { useEffect, useState } from 'react';
import type { Key } from '../i18n';
import type { Courier } from './types';

/** The app reports at least every 30 s while tracking; past this the reading is old. */
export const STALE_MS = 2 * 60_000;
/** Below this the vehicle counts as stopped: receivers jitter around zero. */
export const STOPPED_KMH = 3;

export type Motion =
  | { kind: 'moving'; kmh: number; heading: number | null }
  | { kind: 'stopped' | 'unknown' | 'none' | 'paused' }
  | { kind: 'stale'; forMs: number };

export function motionOf(courier: Pick<Courier, 'position' | 'sharing'>, now: number): Motion {
  if (!courier.sharing) return { kind: 'paused' };
  const at = courier.position;
  if (!at) return { kind: 'none' };
  if (now - at.at > STALE_MS) return { kind: 'stale', forMs: now - at.at };
  if (at.speedKmh === null) return { kind: 'unknown' };
  if (at.speedKmh < STOPPED_KMH) return { kind: 'stopped' };
  return { kind: 'moving', kmh: at.speedKmh, heading: at.heading };
}

const age = (ms: number): string => {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} d`;
};

type T = (key: Key, values?: Record<string, string | number>) => string;

export function motionText(motion: Motion, t: T): string {
  if (motion.kind === 'moving') return `${motion.kmh} km/h`;
  if (motion.kind === 'stopped') return t('motion.stopped');
  if (motion.kind === 'stale') return t('motion.stale', { age: age(motion.forMs) });
  if (motion.kind === 'paused') return t('queue.paused');
  if (motion.kind === 'none') return t('queue.noSignal');
  // A position without a speed reading: say so, a bare dash reads as broken.
  return t('motion.unknown');
}

/** Clock that re-renders, so a silent driver turns stale without waiting for new data. */
export function useNow(everyMs = 10_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(timer);
  }, [everyMs]);
  return now;
}
