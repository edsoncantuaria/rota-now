import { describe, expect, it } from 'vitest';
import { cityDescription, gridPoint, regionPoint } from '../../src/domain/city';
import { haversineM, planRoute, progressOnRoute, routeLengthM } from '../../src/domain/geo';
import {
  canDo,
  etaMinutes,
  minutesLate,
  randomCode,
  rankCandidates,
  shownStatus,
} from '../../src/domain/orders';
import { orderInput, phone } from '../../src/domain/validation';
import { hashPassword, timingSafeEqual, verifyPassword } from '../../src/lib/crypto';
import { startOfLocalDay } from '../../src/lib/time';

describe('geography', () => {
  const from = gridPoint([0, 0]);
  const to = regionPoint('centro');

  it('routes along the grid and measures progress on it', () => {
    const route = planRoute(from, to);
    expect(route).toHaveLength(3);
    expect(routeLengthM(route)).toBeGreaterThan(haversineM(from, to));
    expect(progressOnRoute(route, from)).toBe(0);
    expect(progressOnRoute(route, to)).toBeCloseTo(1);
    expect(planRoute(from, from)).toHaveLength(1);
  });

  it('describes the demo city', () => {
    expect(cityDescription().regions.map((r) => r.id)).toContain('centro');
  });
});

describe('order rules', () => {
  it('derives lateness only for active orders', () => {
    expect(shownStatus('assigned', 0, 1)).toBe('late');
    expect(shownStatus('pending', 0, 1)).toBe('pending');
    expect(minutesLate('picked_up', 0, 61_000)).toBe(2);
    expect(minutesLate('delivered', 0, 61_000)).toBe(0);
  });

  it('only allows valid transitions', () => {
    expect(canDo('deliver', 'picked_up')).toBe(true);
    expect(canDo('deliver', 'assigned')).toBe(false);
    expect(canDo('cancel', 'delivered')).toBe(false);
  });

  it('ranks the closest available courier first and paused ones last', () => {
    const ranked = rankCandidates([
      { courierId: 'paused', distanceM: 1, activeCount: 0, paused: true },
      { courierId: 'far', distanceM: 900, activeCount: 0, paused: false },
      { courierId: 'near', distanceM: 100, activeCount: 1, paused: false },
    ]);
    expect(ranked.map((c) => c.courierId)).toEqual(['near', 'far', 'paused']);
  });

  it('estimates minutes by vehicle and draws 4-digit codes', () => {
    expect(etaMinutes(1000, 'bike')).toBe(4);
    expect(etaMinutes(1, 'moto')).toBe(1);
    expect(randomCode()).toMatch(/^\d{4}$/);
  });
});

describe('input and secrets', () => {
  it('normalises Brazilian phones and rejects the rest', () => {
    expect(phone.parse('+55 (21) 98888-7777')).toBe('21988887777');
    expect(phone.safeParse('123').success).toBe(false);
    expect(orderInput.safeParse({}).success).toBe(false);
  });

  it('hashes passwords with a salt and compares in constant time', async () => {
    const hash = await hashPassword('secret-password');
    expect(hash).not.toBe(await hashPassword('secret-password'));
    expect(await verifyPassword('secret-password', hash)).toBe(true);
    expect(await verifyPassword('other', hash)).toBe(false);
    expect(await verifyPassword('other', 'garbage')).toBe(false);
    expect(timingSafeEqual('ab', 'abc')).toBe(false);
  });

  it('starts the day at São Paulo midnight', () => {
    expect(startOfLocalDay(Date.parse('2026-12-10T02:00:00Z'))).toBe(
      Date.parse('2026-12-09T00:00:00-03:00'),
    );
  });
});
