import { describe, expect, it } from 'vitest';
import { dueFrom } from '../../web/src/lib/due';
import { motionOf, motionText, STALE_MS } from '../../web/src/lib/motion';
import { bearingDeg } from '../../src/domain/geo';
import { pointOnShuttle } from '../../src/seed/demo-motion';

const NOW = 1_800_000_000_000;
const driver = (speedKmh: number | null, age = 0, sharing = true) => ({
  sharing,
  position: { lat: 0, lng: 0, at: NOW - age, speedKmh, heading: 90 },
});
const t = (key: string, values?: Record<string, string | number>) =>
  values ? `${key}:${Object.values(values).join()}` : key;
const shown = (courier: Parameters<typeof motionOf>[0]) => motionText(motionOf(courier, NOW), t);

describe('what the dispatch screen says about speed', () => {
  it('shows km/h only for a fresh reading of a moving vehicle', () => {
    expect(shown(driver(42))).toBe('42 km/h');
    expect(shown(driver(2))).toBe('motion.stopped');
    expect(shown(driver(null))).toBe('motion.unknown');
    expect(shown(driver(42, STALE_MS + 180_000))).toBe('motion.stale:5 min');
    expect(shown(driver(42, 0, false))).toBe('queue.paused');
    expect(shown({ sharing: true, position: null })).toBe('queue.noSignal');
  });
});

describe('reschedule time', () => {
  it('builds today or tomorrow at the typed hour and rejects anything else', () => {
    const now = new Date(2027, 0, 15, 9, 0).getTime();
    expect(dueFrom('today', '14:30', now)).toBe(new Date(2027, 0, 15, 14, 30).getTime());
    expect(dueFrom('tomorrow', '8:05', now)).toBe(new Date(2027, 0, 16, 8, 5).getTime());
    for (const bad of ['', '25:00', '12h', '12:60']) expect(dueFrom('today', bad, now)).toBeNull();
  });
});

describe('demo movement', () => {
  const route = [
    { lat: 0, lng: 0 },
    { lat: 0, lng: 0.01 },
  ];
  it('faces the direction of travel and turns around at the end', () => {
    expect(bearingDeg(route[0]!, route[1]!)).toBe(90);
    const out = pointOnShuttle(route, 10, 50_000);
    expect(out.heading).toBe(90);
    expect(out.at.lng).toBeGreaterThan(0);
    expect(pointOnShuttle(route, 10, 150_000).heading).toBe(270);
  });
});
