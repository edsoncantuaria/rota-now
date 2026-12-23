import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../src/env';
import { RateLimitError, retryAt, timedFetch } from '../../src/risk/http';
import {
  brasiliaDay,
  fogoCruzado,
  forgetToken,
  parseBrasiliaDate,
  parseOccurrences,
  wantedStates,
} from '../../src/risk/providers/fogo-cruzado';
import type { SyncReport } from '../../src/risk/providers/provider';

const NOW = Date.parse('2026-12-23T15:00:00Z');
const HOUR = 3_600_000;
const STATES = [
  { id: 'id-rj', name: 'Rio de Janeiro' },
  { id: 'id-pe', name: 'Pernambuco' },
  { id: 'id-ba', name: 'Bahia' },
  { id: 'id-pa', name: 'Pará' },
];
const occurrence = (id: string) => ({
  id,
  latitude: '-22.9',
  longitude: '-43.2',
  date: '2026-12-23T11:00:00',
});
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

interface Script {
  refresh?: () => Response;
  occurrences?: (url: URL, token: string) => Response;
  expiresIn?: number;
}

function fakeApi(script: Script = {}) {
  const calls: string[] = [];
  let tokens = 0;
  const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace('/api/v2', '');
    const token = new Headers(init?.headers).get('authorization')?.replace('Bearer ', '') ?? '';
    calls.push(`${path}${token ? `:${token}` : ''}`);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    const issue = () =>
      json({ data: { accessToken: `t${++tokens}`, expiresIn: script.expiresIn ?? 3600 } });
    if (path === '/auth/login') return issue();
    if (path === '/auth/refresh') return script.refresh ? script.refresh() : issue();
    if (path === '/states') return json({ data: STATES });
    if (script.occurrences) return script.occurrences(url, token);
    return json({
      pageMeta: { hasNextPage: false },
      data: [occurrence(url.searchParams.get('idState')!)],
    });
  });
  return { calls, fetcher: fetcher as unknown as typeof fetch };
}

function run(fetcher: typeof fetch, env: Partial<Env> = {}, now = NOW) {
  let report: SyncReport = {};
  const events = fogoCruzado.fetchEvents!({
    env: { FOGO_CRUZADO_EMAIL: 'a@b.c', FOGO_CRUZADO_PASSWORD: 'x', ...env } as Env,
    fetch: fetcher,
    now,
    zones: async () => [],
    report: (value) => {
      report = value;
    },
  });
  return { events, report: () => report };
}

const count = (calls: string[], path: string) => calls.filter((c) => c.startsWith(path)).length;

beforeEach(() => forgetToken());

describe('Fogo Cruzado session', () => {
  it('renews an expired token through /auth/refresh with the current one', async () => {
    const api = fakeApi();
    await run(api.fetcher).events;
    await run(api.fetcher, {}, NOW + 2 * HOUR).events;
    expect(count(api.calls, '/auth/login')).toBe(1);
    expect(api.calls).toContain('/auth/refresh:t1');
    expect(api.calls.at(-1)).toBe('/occurrences:t2');
  });

  it('falls back to the password when the refresh is refused', async () => {
    const api = fakeApi({ refresh: () => json({}, 401) });
    await run(api.fetcher).events;
    await run(api.fetcher, {}, NOW + 2 * HOUR).events;
    expect(count(api.calls, '/auth/refresh')).toBe(1);
    expect(count(api.calls, '/auth/login')).toBe(2);
  });

  it('gives up when even a new login is rejected', async () => {
    const api = fakeApi({ occurrences: () => json({}, 401) });
    await expect(run(api.fetcher).events).rejects.toThrow('rejected the credentials');
    expect(count(api.calls, '/auth/login')).toBe(2);
  });
});

describe('Fogo Cruzado client identity', () => {
  it('names itself on login, refresh and every read', async () => {
    const api = fakeApi();
    await run(api.fetcher).events;
    await run(api.fetcher, {}, NOW + 2 * HOUR).events;
    const sent = vi.mocked(api.fetcher).mock.calls.map(([url, init]) => ({
      path: new URL(String(url)).pathname,
      agent: new Headers(init?.headers).get('user-agent'),
    }));
    for (const path of ['/auth/login', '/auth/refresh', '/states', '/occurrences'])
      expect(sent.some((call) => call.path.endsWith(path))).toBe(true);
    expect(new Set(sent.map((call) => call.agent))).toEqual(
      new Set(['RotaNow/1.0 (+https://rotanow.edsondev.com.br)']),
    );
  });
});

describe('Fogo Cruzado reading', () => {
  it('reads RJ, PE, BA and PA by default and honours both settings', async () => {
    const api = fakeApi();
    const reading = run(api.fetcher);
    expect((await reading.events).map((e) => e.externalRef)).toEqual(STATES.map((s) => s.id));
    expect(reading.report()).toEqual({ states: ['RJ', 'PE', 'BA', 'PA'], truncated: false });
    expect(wantedStates({ FOGOCRUZADO_STATES: 'pe, ba' } as Env)).toEqual(['PE', 'BA']);
    expect(wantedStates({ FOGOCRUZADO_STATE: 'Pará' } as Env)).toEqual(['PA']);
  });

  it('reports the page cap instead of dropping records silently', async () => {
    const api = fakeApi({
      occurrences: (url) =>
        json({
          pageMeta: { hasNextPage: true },
          data: [occurrence(url.searchParams.get('page')!)],
        }),
    });
    const reading = run(api.fetcher, { FOGOCRUZADO_STATES: 'RJ' });
    expect(await reading.events).toHaveLength(5);
    expect(reading.report().truncated).toBe(true);
  });

  it('keeps what arrived when the limit is hit midway and records when to come back', async () => {
    const api = fakeApi({
      occurrences: (url) =>
        url.searchParams.get('idState') === 'id-rj'
          ? json({ pageMeta: {}, data: [occurrence('rj')] })
          : json({}, 429, { 'retry-after': '120' }),
    });
    const reading = run(api.fetcher);
    expect(await reading.events).toHaveLength(1);
    expect(reading.report()).toMatchObject({ states: ['RJ'], rateLimitedUntil: NOW + 120_000 });
    expect(count(api.calls, '/occurrences')).toBe(2);
  });

  it('does not mark the source as failing when another state fails but Rio was read', async () => {
    const api = fakeApi({
      occurrences: (url) =>
        url.searchParams.get('idState') === 'id-rj'
          ? json({ pageMeta: {}, data: [occurrence('rj')] })
          : json({}, 503),
    });
    const reading = run(api.fetcher);
    expect(await reading.events).toHaveLength(1);
    expect(reading.report()).toEqual({ states: ['RJ'], truncated: false });
  });

  it('marks the source as failing when Rio is the state that fails', async () => {
    const api = fakeApi({
      occurrences: (url) =>
        url.searchParams.get('idState') === 'id-rj'
          ? json({}, 503)
          : json({ pageMeta: {}, data: [] }),
    });
    const reading = run(api.fetcher);
    await reading.events;
    expect(reading.report()).toMatchObject({ error: 'Fogo Cruzado answered 503' });
  });

  it('fails as rate limited, or with the server status, when nothing arrived', async () => {
    const limited = fakeApi({ occurrences: () => json({}, 429) });
    await expect(run(limited.fetcher).events).rejects.toBeInstanceOf(RateLimitError);
    forgetToken();
    const broken = fakeApi({ occurrences: () => json({}, 503) });
    await expect(run(broken.fetcher).events).rejects.toThrow('answered 503');
  });
});

describe('time and limits', () => {
  it('reads Z and missing offset as Brasília time and keeps numeric offsets', () => {
    const expected = Date.parse('2026-12-23T14:00:00Z');
    expect(parseBrasiliaDate('2026-12-23T11:00:00')).toBe(expected);
    expect(parseBrasiliaDate('2026-12-23 11:00:00')).toBe(expected);
    expect(parseBrasiliaDate('2026-12-23T11:00:00.000Z')).toBe(expected);
    expect(parseBrasiliaDate('2026-12-23T14:00:00+00:00')).toBe(expected);
    expect(parseBrasiliaDate('2026-12-23T11:00:00-03:00')).toBe(expected);
    expect(parseOccurrences({ data: [occurrence('a')] }, NOW)[0]!.occurredAt).toBe(expected);
  });

  it('asks for Brasília calendar days', async () => {
    // 01:30 UTC is still the previous day in Brasília.
    const late = Date.parse('2026-12-23T01:30:00Z');
    expect(brasiliaDay(late)).toBe('2026-12-22');
    const urls: URL[] = [];
    const api = fakeApi({
      occurrences: (url) => {
        urls.push(url);
        return json({ pageMeta: {}, data: [] });
      },
    });
    await run(api.fetcher, { FOGOCRUZADO_STATES: 'RJ' }, late).events;
    expect(urls[0]!.searchParams.get('initialdate')).toBe('2026-12-21');
    expect(urls[0]!.searchParams.get('finaldate')).toBe('2026-12-22');
  });

  it('aborts a source that does not answer in time', async () => {
    const hang = ((_url: string, init: RequestInit) =>
      new Promise((_done, fail) =>
        init.signal!.addEventListener('abort', () => fail(init.signal!.reason)),
      )) as unknown as typeof fetch;
    const ctx = { env: { RISK_FETCH_TIMEOUT_MS: '20' }, fetch: hang, now: NOW };
    await expect(timedFetch(ctx, 'ISP', 'https://source.test')).rejects.toThrow(/timeout/i);
  });

  it('understands Retry-After as seconds, as a date and when it is missing', () => {
    const at = (value?: string) =>
      retryAt(new Response(null, value ? { headers: { 'retry-after': value } } : {}), NOW) - NOW;
    expect(at('30')).toBe(30_000);
    expect(at(new Date(NOW + 90_000).toUTCString())).toBe(90_000);
    expect(at()).toBe(600_000);
  });
});
