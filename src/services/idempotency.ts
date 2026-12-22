import { and, eq } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { idempotencyMutations } from '../db/schema';

export interface IdempotentResult {
  status: number;
  body: unknown;
  replayed: boolean;
}

/**
 * Replays a courier-app mutation with the same clientMutationId instead of applying it twice.
 * The scope is per courier so two devices never collide.
 */
export async function withIdempotency(
  db: AppDb,
  businessId: string,
  scope: string,
  mutationId: string | undefined,
  run: () => Promise<{ status: number; body: unknown }>,
  now: number,
): Promise<IdempotentResult> {
  if (!mutationId) {
    const result = await run();
    return { ...result, replayed: false };
  }
  const existing = await db
    .select()
    .from(idempotencyMutations)
    .where(
      and(
        eq(idempotencyMutations.scope, scope),
        eq(idempotencyMutations.mutationId, mutationId),
      ),
    )
    .get();
  if (existing) {
    let body: unknown = {};
    try {
      body = JSON.parse(existing.body) as unknown;
    } catch {
      body = {};
    }
    return { status: existing.status, body, replayed: true };
  }
  const result = await run();
  if (result.status < 500) {
    await db
      .insert(idempotencyMutations)
      .values({
        scope,
        mutationId,
        businessId,
        status: result.status,
        body: JSON.stringify(result.body),
        createdAt: now,
      })
      .onConflictDoNothing();
  }
  return { ...result, replayed: false };
}

export const mutationIdFrom = (
  header: string | undefined,
  body: { clientMutationId?: string } | undefined,
): string | undefined => {
  const value = header?.trim() || body?.clientMutationId?.trim();
  return value ? value.slice(0, 100) : undefined;
};
