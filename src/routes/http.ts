import type { Context } from 'hono';
import type { ZodType, ZodTypeDef } from 'zod';
import type { AppBindings } from '../env';

type Ctx = Context<AppBindings>;

/** Reads a JSON body without failing the request; webhook signatures validate the raw text. */
export async function readJson(c: Ctx): Promise<unknown> {
  try {
    return (await c.req.json()) as unknown;
  } catch {
    return null;
  }
}

/** Reads and validates the JSON body; returns the ready 400 response when invalid. */
export async function readBody<T>(
  c: Ctx,
  schema: ZodType<T, ZodTypeDef, unknown>,
): Promise<{ data: T } | { response: Response }> {
  const raw = await c.req.json().catch(() => null);
  const parsed = schema.safeParse(raw);
  if (parsed.success) return { data: parsed.data };
  const details = parsed.error.issues.map((i) => ({ field: i.path.join('.'), code: i.message }));
  return { response: c.json({ error: 'invalid_data', details }, 400) };
}

/** Work that outlives the response; its failure is logged, never shown to the caller. */
export function inBackground(c: Ctx, work: Promise<unknown>): void {
  const logged = work.catch((error: unknown) => console.error('background work failed', error));
  try {
    c.executionCtx.waitUntil(logged);
  } catch {
    // Direct calls in tests have no execution context; the promise still runs.
  }
}

export const clientIp = (c: Ctx): string => c.req.header('cf-connecting-ip') ?? 'local';

/**
 * Private answer the client revalidates each time: unchanged data costs a 304 and no body.
 * `tagged` is the part that identifies it, when the body also carries a clock.
 */
export async function revalidated(c: Ctx, body: object, tagged: unknown = body): Promise<Response> {
  const bytes = new TextEncoder().encode(JSON.stringify(tagged));
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  const tag = `W/"${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')}"`;
  c.header('etag', tag);
  c.header('cache-control', 'private, no-cache');
  c.header('vary', 'Cookie, Authorization', { append: true });
  return c.req.header('if-none-match') === tag ? c.body(null, 304) : c.json(body);
}
