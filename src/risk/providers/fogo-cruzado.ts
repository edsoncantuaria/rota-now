/*
 * Fogo Cruzado API v2 (https://api.fogocruzado.org.br/docs): shootings reported in the metro
 * areas it covers. Needs an account; without credentials the adapter stays off and returns nothing.
 * Commercial use has to be cleared with the provider before production.
 */
import type { Env } from '../../env';
import { RateLimitError } from '../http';
import { TIMEZONE } from '../score';
import type { RiskEventInput } from '../types';
import { CredentialsError, fogoGet } from './fogo-cruzado-auth';
import type { ProviderContext, RiskDataProvider } from './provider';

export { FOGOCRUZADO_BASE_URL, forgetToken } from './fogo-cruzado-auth';

export const STATE_NAMES: Record<string, string> = {
  RJ: 'Rio de Janeiro',
  PE: 'Pernambuco',
  BA: 'Bahia',
  PA: 'Pará',
};
const HOME_STATE = 'RJ';
const TTL_MS = 4 * 3_600_000;
const RADIUS_M = 400;
export const MAX_PAGES = 5;
const PAGE_SIZE = 100;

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

/**
 * The API publishes Brasília time and marks it with a `Z` it does not mean, so `Z` and no offset
 * are both read as -03:00. A numeric offset is taken as written.
 */
export function parseBrasiliaDate(value: string): number {
  const iso = value.trim().replace(' ', 'T').replace(/Z$/i, '');
  if (/[+-]\d{2}:?\d{2}$/.test(iso)) return Date.parse(iso);
  return Date.parse(`${iso.includes('T') ? iso : `${iso}T00:00:00`}-03:00`);
}

/** AAAA-MM-DD on the Brasília calendar, the one the date filters use. */
export const brasiliaDay = (at: number): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE }).format(at);

/** Occurrences become events. Victim data is personal and is never stored. */
export function parseOccurrences(payload: unknown, now: number): RiskEventInput[] {
  const rows = (payload as { data?: Occurrence[] })?.data;
  if (!Array.isArray(rows)) throw new Error('Fogo Cruzado answer without data');
  return rows.flatMap((row) => {
    const lat = Number(row.latitude);
    const lng = Number(row.longitude);
    const at = parseBrasiliaDate(row.date ?? '');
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

const fold = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toUpperCase();

/** State codes to read: the list, else the older single variable (name or code), else all four. */
export function wantedStates(env: Env): string[] {
  const raw = env.FOGOCRUZADO_STATES || env.FOGOCRUZADO_STATE || Object.keys(STATE_NAMES).join(',');
  const codes = raw.split(',').map((item) => {
    const wanted = fold(item);
    const byName = Object.entries(STATE_NAMES).find(([, name]) => fold(name) === wanted);
    return byName?.[0] ?? wanted;
  });
  return [...new Set(codes.filter(Boolean))];
}

async function stateIds(ctx: ProviderContext): Promise<Map<string, string>> {
  const states = (await fogoGet(ctx, '/states')) as { data?: { id: string; name: string }[] };
  const ids = new Map<string, string>();
  for (const code of wantedStates(ctx.env)) {
    const name = fold(STATE_NAMES[code] ?? code);
    const found = states.data?.find((s) => fold(s.name) === name);
    if (found) ids.set(code, found.id);
  }
  if (ids.size === 0) throw new Error('Fogo Cruzado does not list any of the configured states');
  return ids;
}

interface StatePage {
  events: RiskEventInput[];
  truncated: boolean;
}

async function stateEvents(ctx: ProviderContext, id: string): Promise<StatePage> {
  const events: RiskEventInput[] = [];
  const window =
    `&initialdate=${brasiliaDay(ctx.now - 86_400_000)}` + `&finaldate=${brasiliaDay(ctx.now)}`;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const payload = (await fogoGet(
      ctx,
      `/occurrences?order=DESC&page=${page}&take=${PAGE_SIZE}&idState=${encodeURIComponent(id)}${window}`,
    )) as { pageMeta?: { hasNextPage?: boolean } };
    events.push(...parseOccurrences(payload, ctx.now));
    if (!payload.pageMeta?.hasNextPage) return { events, truncated: false };
  }
  return { events, truncated: true };
}

/*
 * One state failing keeps the others; a rate limit or a refused account stops the round. Only a
 * failure of the home state marks the source as failing: elsewhere the state just drops out of
 * the watched ones, so it must not put Rio de Janeiro in doubt.
 */
async function fetchEvents(ctx: ProviderContext): Promise<RiskEventInput[]> {
  const events: RiskEventInput[] = [];
  const done: string[] = [];
  let truncated = false;
  let failure: unknown = null;
  const failed: string[] = [];
  for (const [code, id] of await stateIds(ctx)) {
    try {
      const page = await stateEvents(ctx, id);
      events.push(...page.events);
      truncated ||= page.truncated;
      done.push(code);
    } catch (error) {
      failure = error;
      failed.push(code);
      console.warn(`Fogo Cruzado: ${code} not read`, error);
      if (error instanceof RateLimitError || error instanceof CredentialsError) break;
    }
  }
  if (failure && done.length === 0) throw failure;
  const homeRead = done.includes(HOME_STATE) && !failed.includes(HOME_STATE);
  ctx.report?.({
    states: done,
    truncated,
    ...(failure instanceof Error && !homeRead ? { error: failure.message } : {}),
    ...(failure instanceof RateLimitError ? { rateLimitedUntil: failure.retryAt } : {}),
  });
  return events;
}

export const fogoCruzado: RiskDataProvider = {
  id: 'fogocruzado',
  uf: Object.keys(STATE_NAMES),
  intervalMs: 10 * 60_000,
  status: (env) =>
    env.FOGO_CRUZADO_EMAIL && env.FOGO_CRUZADO_PASSWORD
      ? { enabled: true }
      : { enabled: false, reason: 'missing_credentials' },
  fetchEvents,
};
