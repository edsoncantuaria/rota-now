import { and, asc, eq, gte, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { chatMessages, couriers, orderEvents, orders } from '../db/schema';
import { newId } from '../lib/crypto';
import { parseAudioDataUrl, type AudioType } from '../lib/audio';
import { base64ToBytes } from '../lib/photo';
import { DAY } from '../lib/time';

/** Conversations keep a sliding window: older messages are never returned and get deleted. */
export const CHAT_RETENTION_MS = 7 * DAY;

export const chatCutoff = (now: number): number => now - CHAT_RETENTION_MS;

export interface ChatThread {
  businessId: string;
  courierId: string;
  orderId: string | null;
}

export interface ChatMessageDto {
  id: string;
  orderId: string | null;
  courierId: string;
  sender: 'dispatch' | 'courier';
  senderUserId: string | null;
  body: string;
  at: number;
  readAt: number | null;
  kind: 'text' | 'audio';
  durationMs: number | null;
  audioType: string | null;
}

export type ChatContent =
  | { kind: 'text'; body: string }
  | { kind: 'audio'; data: string; type: AudioType; durationMs: number };

/** Turns a validated request into what gets stored, or says why the recording is refused. */
export function chatContent(input: {
  body?: string;
  audio?: string;
  durationMs?: number;
}): ChatContent | { error: 'invalid_audio' | 'audio_too_large' } {
  if (input.audio === undefined) return { kind: 'text', body: input.body ?? '' };
  const parsed = parseAudioDataUrl(input.audio);
  if (!parsed.ok) return { error: parsed.error };
  return { kind: 'audio', data: parsed.data, type: parsed.type, durationMs: input.durationMs ?? 0 };
}

/** Line kept on the order timeline. */
export const chatEventDetail = (sender: 'dispatch' | 'courier', content: ChatContent): string =>
  `${sender}: ${content.kind === 'text' ? content.body : 'audio'}`.slice(0, 200);

/** The audio bytes are left out of listings; they are downloaded one by one. */
const columns = {
  id: chatMessages.id,
  orderId: chatMessages.orderId,
  courierId: chatMessages.courierId,
  sender: chatMessages.sender,
  senderUserId: chatMessages.senderUserId,
  body: chatMessages.body,
  at: chatMessages.at,
  readAt: chatMessages.readAt,
  kind: chatMessages.kind,
  durationMs: chatMessages.durationMs,
  audioType: chatMessages.audioType,
};

type Row = Pick<typeof chatMessages.$inferSelect, keyof typeof columns>;

const toDto = (row: Row): ChatMessageDto => ({
  ...row,
  sender: row.sender === 'courier' ? 'courier' : 'dispatch',
  kind: row.kind === 'audio' ? 'audio' : 'text',
});

const inThread = (thread: ChatThread, now: number) =>
  and(
    eq(chatMessages.businessId, thread.businessId),
    eq(chatMessages.courierId, thread.courierId),
    thread.orderId === null
      ? isNull(chatMessages.orderId)
      : eq(chatMessages.orderId, thread.orderId),
    gte(chatMessages.at, chatCutoff(now)),
  );

/**
 * Deletes messages past the window, their recordings with them, and blanks the copy of their text
 * on order timelines. Runs on the daily purge and whenever a conversation is read or written.
 */
export function expiredChat(db: AppDb, now: number) {
  return [
    db.delete(chatMessages).where(lt(chatMessages.at, chatCutoff(now))),
    db
      .update(orderEvents)
      .set({ detail: '' })
      .where(
        and(
          eq(orderEvents.type, 'chat'),
          lt(orderEvents.at, chatCutoff(now)),
          ne(orderEvents.detail, ''),
        ),
      ),
  ] as const;
}

export async function expireChat(db: AppDb, now: number): Promise<void> {
  await db.batch([...expiredChat(db, now)]);
}

export async function resolveOrderThread(
  db: AppDb,
  businessId: string,
  orderId: string,
): Promise<ChatThread | null> {
  const order = await db
    .select({ id: orders.id, courierId: orders.courierId })
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.businessId, businessId)))
    .get();
  if (!order) return null;
  if (!order.courierId) return null;
  return { businessId, courierId: order.courierId, orderId: order.id };
}

export async function listMessages(
  db: AppDb,
  thread: ChatThread,
  now: number,
  limit = 500,
): Promise<ChatMessageDto[]> {
  await expireChat(db, now);
  const rows = await db
    .select(columns)
    .from(chatMessages)
    .where(inThread(thread, now))
    .orderBy(asc(chatMessages.at))
    .limit(limit)
    .all();
  return rows.map(toDto);
}

export async function sendMessage(
  db: AppDb,
  thread: ChatThread,
  message: { sender: 'dispatch' | 'courier'; senderUserId?: string | null; content: ChatContent },
  now: number,
): Promise<ChatMessageDto> {
  await expireChat(db, now);
  const id = newId();
  const { content } = message;
  await db.insert(chatMessages).values({
    id,
    businessId: thread.businessId,
    orderId: thread.orderId,
    courierId: thread.courierId,
    sender: message.sender,
    senderUserId: message.senderUserId ?? null,
    body: content.kind === 'text' ? content.body : '',
    at: now,
    readAt: null,
    kind: content.kind,
    audioData: content.kind === 'audio' ? content.data : null,
    audioType: content.kind === 'audio' ? content.type : null,
    durationMs: content.kind === 'audio' ? content.durationMs : null,
  });
  const row = await db.select(columns).from(chatMessages).where(eq(chatMessages.id, id)).get();
  if (!row) throw new Error('chat message vanished after insert');
  return toDto(row);
}

/**
 * The recording of one message, only for who takes part in the conversation: the company, and for
 * the driver app only that driver's own messages.
 */
export async function messageAudio(
  db: AppDb,
  who: { businessId: string; courierId?: string },
  messageId: string,
  now: number,
): Promise<Response | null> {
  const row = await db
    .select({ data: chatMessages.audioData, type: chatMessages.audioType })
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.id, messageId),
        eq(chatMessages.businessId, who.businessId),
        who.courierId ? eq(chatMessages.courierId, who.courierId) : undefined,
        inArray(chatMessages.kind, ['audio']),
        gte(chatMessages.at, chatCutoff(now)),
      ),
    )
    .get();
  if (!row?.data || !row.type) return null;
  return new Response(base64ToBytes(row.data), {
    headers: {
      'content-type': row.type,
      'cache-control': 'private, max-age=3600',
      'x-content-type-options': 'nosniff',
    },
  });
}

/** Marks the other side's messages as read; returns how many changed. */
export async function markRead(
  db: AppDb,
  thread: ChatThread,
  reader: 'dispatch' | 'courier',
  now: number,
): Promise<number> {
  const other = reader === 'dispatch' ? 'courier' : 'dispatch';
  const updated = await db
    .update(chatMessages)
    .set({ readAt: now })
    .where(and(inThread(thread, now), eq(chatMessages.sender, other), isNull(chatMessages.readAt)))
    .returning({ id: chatMessages.id })
    .all();
  return updated.length;
}

export async function unreadCount(
  db: AppDb,
  thread: ChatThread,
  reader: 'dispatch' | 'courier',
  now: number,
): Promise<number> {
  const other = reader === 'dispatch' ? 'courier' : 'dispatch';
  const row = await db
    .select({ n: sql<number>`count(*)` })
    .from(chatMessages)
    .where(and(inThread(thread, now), eq(chatMessages.sender, other), isNull(chatMessages.readAt)))
    .get();
  return row?.n ?? 0;
}

export async function threadByOrderForCourier(
  db: AppDb,
  courierId: string,
  orderId: string,
  businessId: string,
): Promise<ChatThread | null> {
  const order = await db
    .select({ id: orders.id, courierId: orders.courierId })
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.courierId, courierId)))
    .get();
  if (!order) return null;
  return { businessId, courierId, orderId: order.id };
}

export async function courierExists(db: AppDb, businessId: string, courierId: string) {
  return !!(await db
    .select({ id: couriers.id })
    .from(couriers)
    .where(and(eq(couriers.id, courierId), eq(couriers.businessId, businessId)))
    .get());
}

export async function unreadOverview(db: AppDb, businessId: string, now: number) {
  const rows = await db
    .select({
      courierId: chatMessages.courierId,
      orderId: chatMessages.orderId,
      count: sql<number>`count(*)`,
    })
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.businessId, businessId),
        eq(chatMessages.sender, 'courier'),
        isNull(chatMessages.readAt),
        gte(chatMessages.at, chatCutoff(now)),
      ),
    )
    .groupBy(chatMessages.courierId, chatMessages.orderId)
    .all();
  return {
    total: rows.reduce((sum, row) => sum + row.count, 0),
    threads: rows.map((row) => ({
      courierId: row.courierId,
      orderId: row.orderId,
      unread: row.count,
    })),
  };
}
