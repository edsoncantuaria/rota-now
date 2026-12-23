/*
 * One immutable record per risk route: what was asked, which zones and events counted, what was
 * sent to the engine and what came back. The hash covers those five stored texts.
 */
import { and, eq, isNull } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { businesses, riskAudit, users } from '../db/schema';
import { randomToken, sha256Hex } from '../lib/crypto';

export interface AuditInput {
  businessId: string;
  requestedBy: string;
  request: unknown;
  zones: unknown;
  events: unknown;
  engine: string;
  enginePayload: unknown;
  safeRoute: unknown;
  fastRoute: unknown;
  result: unknown;
  destinationInCritical: boolean;
}

const hashOf = (parts: string[]): Promise<string> => sha256Hex(parts.join('\n'));

export const newAuditKey = (): string => `ra_${randomToken(24)}`;

export async function writeAudit(db: AppDb, key: string, input: AuditInput, now: number) {
  const request = JSON.stringify(input.request);
  const zones = JSON.stringify(input.zones);
  const events = JSON.stringify(input.events);
  const enginePayload = JSON.stringify(input.enginePayload ?? null);
  const result = JSON.stringify(input.result);
  await db.insert(riskAudit).values({
    auditKey: key,
    businessId: input.businessId,
    requestedBy: input.requestedBy,
    requestedAt: now,
    request,
    zones,
    events,
    engine: input.engine,
    enginePayload,
    safeRoute: JSON.stringify(input.safeRoute),
    fastRoute: JSON.stringify(input.fastRoute),
    result,
    destinationInCritical: input.destinationInCritical ? 1 : 0,
    payloadSha256: await hashOf([request, zones, events, enginePayload, result]),
  });
}

const intact = async (row: typeof riskAudit.$inferSelect): Promise<boolean> =>
  (await hashOf([row.request, row.zones, row.events, row.enginePayload ?? 'null', row.result])) ===
  row.payloadSha256;

/**
 * Whether a record of this company exists and still matches its hash, with who and when. The
 * answer never carries the record key, and another company's record reads as not found.
 */
export async function verifyAudit(db: AppDb, businessId: string, key: string) {
  const found = await db
    .select({ row: riskAudit, company: businesses.name })
    .from(riskAudit)
    .innerJoin(businesses, eq(businesses.id, riskAudit.businessId))
    .where(and(eq(riskAudit.auditKey, key), eq(riskAudit.businessId, businessId)))
    .get();
  if (!found) return { valid: false as const, reason: 'not_found' as const };
  const { row, company } = found;
  if (!(await intact(row))) return { valid: false as const, reason: 'altered' as const };
  const nameOf = async (id: string | null): Promise<string | null> => {
    if (!id) return null;
    const user = await db
      .select({ name: users.name })
      .from(users)
      .where(and(eq(users.id, id), eq(users.businessId, businessId)))
      .get();
    return user?.name ?? null;
  };
  return {
    valid: true as const,
    company,
    issued_at: row.requestedAt,
    issued_by: await nameOf(row.requestedBy),
    approved_at: row.approvedAt,
    approved_by: await nameOf(row.approvedBy),
  };
}

const read = (value: string | null): unknown => (value === null ? null : JSON.parse(value));

export async function readAudit(db: AppDb, businessId: string, key: string) {
  const row = await db
    .select()
    .from(riskAudit)
    .where(and(eq(riskAudit.auditKey, key), eq(riskAudit.businessId, businessId)))
    .get();
  if (!row) return null;
  return {
    audit_key: row.auditKey,
    requested_at: row.requestedAt,
    requested_by: row.requestedBy,
    engine: row.engine,
    request: read(row.request),
    zones: read(row.zones),
    events: read(row.events),
    engine_payload: read(row.enginePayload),
    safe_route: read(row.safeRoute),
    fast_route: read(row.fastRoute),
    result: read(row.result),
    destino_em_zona_critica: row.destinationInCritical === 1,
    approved_by: row.approvedBy,
    approved_at: row.approvedAt,
    payload_sha256: row.payloadSha256,
    integrity: (await intact(row)) ? ('ok' as const) : ('mismatch' as const),
  };
}

export async function approveAudit(
  db: AppDb,
  businessId: string,
  key: string,
  userId: string,
  now: number,
): Promise<'ok' | 'not_found' | 'already_approved'> {
  const mine = and(eq(riskAudit.auditKey, key), eq(riskAudit.businessId, businessId));
  const row = await db.select({ at: riskAudit.approvedAt }).from(riskAudit).where(mine).get();
  if (!row) return 'not_found';
  if (row.at !== null) return 'already_approved';
  await db
    .update(riskAudit)
    .set({ approvedBy: userId, approvedAt: now })
    .where(and(mine, isNull(riskAudit.approvedAt)));
  return 'ok';
}
