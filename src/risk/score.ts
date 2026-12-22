/* The risk score. Every constant here is an operating parameter, not a measurement. */
import type { Band } from './types';

export const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));
export const round3 = (value: number): number => Math.round(value * 1000) / 1000;

export const STRUCTURAL_WEIGHT = 0.45;
export const HISTORICAL_WEIGHT = 0.55;
/** Static and historical data alone never block a street. */
export const BASE_CEILING = 0.85;
export const BLOCK_FROM = 0.86;

export const baseScore = (structural: number, historical: number): number =>
  Math.min(BASE_CEILING, STRUCTURAL_WEIGHT * structural + HISTORICAL_WEIGHT * historical);

export const combine = (base: number, dynamic: number): number =>
  clamp01(1 - (1 - base) * (1 - dynamic));

export interface TimedSeverity {
  severity: number;
  occurredAt: number;
  expiresAt: number;
}

/** Severity decays with tau = TTL / 2 and drops to zero at expiry. */
export function eventValue(event: TimedSeverity, now: number): number {
  if (now >= event.expiresAt) return 0;
  const tau = (event.expiresAt - event.occurredAt) / 2;
  const age = Math.max(0, now - event.occurredAt);
  return tau > 0 ? clamp01(event.severity) * Math.exp(-age / tau) : 0;
}

export const dynamicScore = (events: readonly TimedSeverity[], now: number): number =>
  1 - events.reduce((product, event) => product * (1 - eventValue(event, now)), 1);

export function bandOf(score: number): Band {
  const value = round3(score);
  if (value <= 0.3) return 'free';
  if (value <= 0.6) return 'attention';
  if (value <= BASE_CEILING) return 'high';
  return 'critical';
}

const lerp = (value: number, from: number, to: number, low: number, high: number): number =>
  low + (high - low) * clamp01((value - from) / (to - from));

/** Cost multiplier of the band. Critical zones are blocked; 20x is what a relaxed one costs. */
export function multiplierOf(score: number): number {
  const band = bandOf(score);
  if (band === 'free') return 1;
  if (band === 'attention') return lerp(score, 0.31, 0.6, 2.5, 5);
  if (band === 'high') return lerp(score, 0.61, 0.85, 10, 20);
  return 20;
}

export const TIMEZONE = 'America/Sao_Paulo';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function localClock(at: number): { hour: number; weekend: boolean } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE,
    hour: 'numeric',
    hourCycle: 'h23',
    weekday: 'short',
  }).formatToParts(at);
  const value = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const day = WEEKDAYS.indexOf(value('weekday'));
  return { hour: Number(value('hour')), weekend: day === 0 || day === 6 };
}

/** Hour-of-day weight for historical crime counts (the public series has no hour column). */
export function timeFactor(at: number): number {
  const { hour, weekend } = localClock(at);
  const band =
    hour < 5 ? 1.25 : hour < 10 ? 0.9 : hour < 17 ? 0.8 : hour < 22 ? 1.0 : (1.15 as number);
  return band * (weekend ? 1.05 : 1);
}

export const RECURRENCE_STEP = 0.1;
export const RECURRENCE_MAX = 0.2;
export const RECURRENCE_DRIVERS = 3;
export const RECURRENCE_RADIUS_M = 150;
export const RECURRENCE_WINDOW_DAYS = 30;
