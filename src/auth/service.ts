import { and, eq, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { STORE_CATALOG } from '../domain/city';
import type { AppDb } from '../db/client';
import { businesses, passwordResets, sessions, stores, users } from '../db/schema';
import { DEMO_EMAIL } from '../demo';
import type { Env, SessionUser } from '../env';
import { hashPassword, newId, randomToken, sha256Hex, verifyPassword } from '../lib/crypto';
import { clearHits, isThrottled, recordHit, type Limit } from '../lib/rate-limit';
import { DAY, HOUR, MINUTE } from '../lib/time';
import { sendMail, smtpConfig } from '../services/mail';

export const SESSION_TTL = 14 * DAY;
const RESET_TTL = HOUR;
/** Attempts per window on the auth routes (login, register, forgot); ops may raise it behind shared NATs. */
export const authMax = (env: { AUTH_LIMITS_MAX?: string }): number => {
  const parsed = Number(env.AUTH_LIMITS_MAX);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.round(parsed) : 5;
};
export const LOGIN_LIMIT = { max: 5, windowMs: 15 * MINUTE };
export const REGISTER_WINDOW = HOUR;
export const RESET_WINDOW = HOUR;

const password = z.string().min(8, 'password_short').max(200);

export const registerInput = z.object({
  business: z.string().trim().min(2).max(80),
  name: z.string().trim().min(2).max(60),
  email: z.string().trim().toLowerCase().email().max(120),
  password,
});
export const loginInput = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(200),
});
export const forgotInput = z.object({ email: z.string().trim().toLowerCase().email() });
export const resetInput = z.object({ token: z.string().min(20).max(200), password });

export type RegisterInput = z.infer<typeof registerInput>;

async function startSession(db: AppDb, userId: string, now: number): Promise<string> {
  const token = randomToken();
  await db.insert(sessions).values({
    tokenHash: await sha256Hex(token),
    userId,
    expiresAt: now + SESSION_TTL,
    createdAt: now,
  });
  return token;
}

export async function register(
  db: AppDb,
  input: RegisterInput,
  now: number,
): Promise<{ token: string } | { error: 'email_taken' }> {
  const taken = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, input.email))
    .get();
  if (taken) return { error: 'email_taken' };
  const businessId = newId();
  const userId = newId();
  await db.insert(businesses).values({ id: businessId, name: input.business, createdAt: now });
  await db.insert(users).values({
    id: userId,
    businessId,
    email: input.email,
    name: input.name,
    passwordHash: await hashPassword(input.password),
    createdAt: now,
  });
  await db.insert(stores).values(
    STORE_CATALOG.map((s) => ({
      id: newId(),
      businessId,
      name: s.name,
      address: s.address,
      lat: s.lat,
      lng: s.lng,
      origin: 'starter',
    })),
  );
  return { token: await startSession(db, userId, now) };
}

export async function login(
  db: AppDb,
  input: z.infer<typeof loginInput>,
  ip: string,
  now: number,
  maxAttempts = 5,
): Promise<{ token: string } | { error: 'invalid_credentials' | 'too_many_attempts' }> {
  const limit: Limit = {
    key: `login:${ip}:${input.email}`,
    max: maxAttempts,
    windowMs: LOGIN_LIMIT.windowMs,
  };
  if (await isThrottled(db, limit, now)) return { error: 'too_many_attempts' };
  const user = await db.select().from(users).where(eq(users.email, input.email)).get();
  const valid = user ? await verifyPassword(input.password, user.passwordHash) : false;
  if (!user || !valid) {
    await recordHit(db, limit, now);
    return { error: 'invalid_credentials' };
  }
  await clearHits(db, limit.key);
  return { token: await startSession(db, user.id, now) };
}

/** Opens a session for the seeded demo dispatcher; only exposed when SEED_DEMO is on. */
export async function demoLogin(
  db: AppDb,
  now: number,
): Promise<{ token: string } | { error: 'demo_unavailable' }> {
  const user = await db.select().from(users).where(eq(users.email, DEMO_EMAIL)).get();
  if (!user) return { error: 'demo_unavailable' };
  return { token: await startSession(db, user.id, now) };
}

export async function logout(db: AppDb, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, await sha256Hex(token)));
}

export async function sessionUser(
  db: AppDb,
  token: string,
  now: number,
): Promise<SessionUser | null> {
  const row = await db
    .select({
      userId: users.id,
      businessId: users.businessId,
      name: users.name,
      email: users.email,
      role: users.role,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, await sha256Hex(token)), gt(sessions.expiresAt, now)))
    .get();
  return row ?? null;
}

/** Issues a one-time reset link and mails it. False when SMTP is not configured or refuses the message. */
export async function requestReset(
  db: AppDb,
  env: Env,
  email: string,
  now: number,
): Promise<boolean> {
  if (smtpConfig(env) === null) return false;
  const user = await db.select().from(users).where(eq(users.email, email)).get();
  if (!user) return true;
  const token = randomToken();
  await db
    .insert(passwordResets)
    .values({ tokenHash: await sha256Hex(token), userId: user.id, expiresAt: now + RESET_TTL });
  return sendMail(env, {
    to: user.email,
    subject: 'Reset your RotaNow password / Redefina sua senha do RotaNow',
    text: `Reset link (valid for 1 hour, single use) / Link de redefinição (vale por 1 hora, uso único):\n${env.APP_URL}/login?reset=${token}`,
  });
}

export async function resetPassword(
  db: AppDb,
  input: z.infer<typeof resetInput>,
  now: number,
): Promise<'ok' | 'invalid_token'> {
  const hash = await sha256Hex(input.token);
  const row = await db
    .select()
    .from(passwordResets)
    .where(
      and(
        eq(passwordResets.tokenHash, hash),
        isNull(passwordResets.usedAt),
        gt(passwordResets.expiresAt, now),
      ),
    )
    .get();
  if (!row) return 'invalid_token';
  await db.update(passwordResets).set({ usedAt: now }).where(eq(passwordResets.tokenHash, hash));
  await db
    .update(users)
    .set({ passwordHash: await hashPassword(input.password) })
    .where(eq(users.id, row.userId));
  await db.delete(sessions).where(eq(sessions.userId, row.userId));
  return 'ok';
}
