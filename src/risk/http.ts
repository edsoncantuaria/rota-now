/* Every call to an external risk source is bounded in time, and HTTP 429 is a state of its own. */

export const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_RETRY_AFTER_MS = 10 * 60_000;
const MAX_RETRY_AFTER_MS = 6 * 3_600_000;

export class RateLimitError extends Error {
  constructor(
    source: string,
    readonly retryAt: number,
  ) {
    super(`${source} answered 429`);
    this.name = 'RateLimitError';
  }
}

export const timeoutMs = (env: { RISK_FETCH_TIMEOUT_MS?: string }): number => {
  const value = Number(env.RISK_FETCH_TIMEOUT_MS);
  return value > 0 ? value : DEFAULT_TIMEOUT_MS;
};

/** `Retry-After` in seconds or as an HTTP date, as the moment a new call is allowed. */
export function retryAt(response: Response, now: number): number {
  const header = response.headers.get('retry-after')?.trim() ?? '';
  const seconds = Number(header);
  const wait = header && Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - now;
  return now + (wait > 0 ? Math.min(wait, MAX_RETRY_AFTER_MS) : DEFAULT_RETRY_AFTER_MS);
}

export interface TimedContext {
  env: { RISK_FETCH_TIMEOUT_MS?: string };
  fetch: typeof fetch;
  now: number;
}

/** The signal also covers reading the body. */
export async function timedFetch(
  ctx: TimedContext,
  source: string,
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const response = await ctx.fetch(url, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs(ctx.env)),
  });
  if (response.status === 429) throw new RateLimitError(source, retryAt(response, ctx.now));
  return response;
}
