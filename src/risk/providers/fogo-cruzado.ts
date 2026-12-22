/*
 * Fogo Cruzado API v2 (https://api.fogocruzado.org.br/docs): shootings reported in the metro
 * areas it covers. Needs an account; without credentials the adapter stays off and returns nothing.
 * Commercial use has to be cleared with the provider before production.
 */
import type { Env } from '../../env';
import type { RiskEventInput } from '../types';
import type { ProviderContext, RiskDataProvider } from './provider';

export const FOGOCRUZADO_BASE_URL = 'https://api-service.fogocruzado.org.br/api/v2';
export const DEFAULT_STATE = 'Rio de Janeiro';
const TTL_MS = 4 * 3_600_000;
const RADIUS_M = 400;
const MAX_PAGES = 5;

interface Occurrence {
  id?: string;
  latitude?: string;
  longitude?: string;
  date?: string;
  policeAction?: boolean;
  neighborhood?: { name?: string };
  victims?: unknown[];
  contextInfo?: { mainReason?: { name?: string } };
}

/** Occurrences become events. Victim data is personal and is never stored. */
export function parseOccurrences(payload: unknown, now: number): RiskEventInput[] {
  const rows = (payload as { data?: Occurrence[] })?.data;
  if (!Array.isArray(rows)) throw new Error('Fogo Cruzado answer without data');
  return rows.flatMap((row) => {
    const lat = Number(row.latitude);
    const lng = Number(row.longitude);
    const at = Date.parse(row.date ?? '');
    if (!row.id || !row.latitude || !row.longitude || !Number.isFinite(lat + lng + at)) return [];
    if (at + TTL_MS <= now) return [];
    return [
      {
        externalRef: row.id,
        category: 'shooting_police',
        severity: row.victims?.length ? 0.95 : 0.85,
        lat,
        lng,
        radiusM: RADIUS_M,
        occurredAt: at,
        expiresAt: at + TTL_MS,
        confirmed: true,
        payload: {
          neighborhood: row.neighborhood?.name ?? '',
          policeAction: row.policeAction === true,
          reason: row.contextInfo?.mainReason?.name ?? '',
        },
      },
    ];
  });
}

const base = (env: Env): string =>
  (env.FOGOCRUZADO_BASE_URL || FOGOCRUZADO_BASE_URL).replace(/\/+$/, '');

interface Token {
  key: string;
  value: string;
  expiresAt: number;
}
let cached: Token | null = null;

export const forgetToken = (): void => {
  cached = null;
};

async function login(ctx: ProviderContext): Promise<string> {
  const key = `${base(ctx.env)}|${ctx.env.FOGO_CRUZADO_EMAIL}`;
  if (cached?.key === key && cached.expiresAt > ctx.now + 60_000) return cached.value;
  const response = await ctx.fetch(`${base(ctx.env)}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: ctx.env.FOGO_CRUZADO_EMAIL,
      password: ctx.env.FOGO_CRUZADO_PASSWORD,
    }),
  });
  if (!response.ok) throw new Error(`Fogo Cruzado login answered ${response.status}`);
  const { data } = (await response.json()) as {
    data?: { accessToken?: string; expiresIn?: number };
  };
  if (!data?.accessToken) throw new Error('Fogo Cruzado login without token');
  cached = { key, value: data.accessToken, expiresAt: ctx.now + (data.expiresIn ?? 3600) * 1000 };
  return data.accessToken;
}

async function get(ctx: ProviderContext, path: string): Promise<unknown> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const token = await login(ctx);
    const response = await ctx.fetch(`${base(ctx.env)}${path}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (response.status === 401) {
      forgetToken();
      continue;
    }
    if (!response.ok) throw new Error(`Fogo Cruzado answered ${response.status}`);
    return response.json();
  }
  throw new Error('Fogo Cruzado rejected the credentials');
}

const day = (at: number): string => new Date(at).toISOString().slice(0, 10);

export const fogoCruzado: RiskDataProvider = {
  id: 'fogocruzado',
  uf: ['RJ', 'PE', 'BA', 'PA'],
  intervalMs: 10 * 60_000,
  status: (env) =>
    env.FOGO_CRUZADO_EMAIL && env.FOGO_CRUZADO_PASSWORD
      ? { enabled: true }
      : { enabled: false, reason: 'missing_credentials' },
  async fetchEvents(ctx) {
    const wanted = ctx.env.FOGOCRUZADO_STATE || DEFAULT_STATE;
    const states = (await get(ctx, '/states')) as { data?: { id: string; name: string }[] };
    const state = states.data?.find((s) => s.name === wanted);
    if (!state) throw new Error(`Fogo Cruzado does not list the state ${wanted}`);
    const events: RiskEventInput[] = [];
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const payload = (await get(
        ctx,
        `/occurrences?order=DESC&page=${page}&take=100&idState=${encodeURIComponent(state.id)}` +
          `&initialdate=${day(ctx.now - 86_400_000)}&finaldate=${day(ctx.now)}`,
      )) as { pageMeta?: { hasNextPage?: boolean } };
      events.push(...parseOccurrences(payload, ctx.now));
      if (!payload.pageMeta?.hasNextPage) break;
    }
    return events;
  },
};
