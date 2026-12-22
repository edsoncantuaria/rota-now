import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { chatMessages, couriers, orders } from '../db/schema';
import { newId } from '../lib/crypto';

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
}

const toDto = (row: typeof chatMessages.$inferSelect): ChatMessageDto => ({
  id: row.id,
  orderId: row.orderId,
  courierId: row.courierId,
  sender: row.sender === 'courier' ? 'courier' : 'dispatch',
  senderUserId: row.senderUserId,
  body: row.body,
  at: row.at,
  readAt: row.readAt,
});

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
  limit = 200,
): Promise<ChatMessageDto[]> {
  const rows = await db
    .select()
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.businessId, thread.businessId),
        eq(chatMessages.courierId, thread.courierId),
        thread.orderId === null
          ? isNull(chatMessages.orderId)
          : eq(chatMessages.orderId, thread.orderId),
      ),
    )
    .orderBy(asc(chatMessages.at))
    .limit(limit)
    .all();
  return rows.map(toDto);
}

export async function sendMessage(
  db: AppDb,
  thread: ChatThread,
  message: { sender: 'dispatch' | 'courier'; senderUserId?: string | null; body: string },
  now: number,
): Promise<ChatMessageDto> {
  const id = newId();
  await db.insert(chatMessages).values({
    id,
    businessId: thread.businessId,
    orderId: thread.orderId,
    courierId: thread.courierId,
    sender: message.sender,
    senderUserId: message.senderUserId ?? null,
    body: message.body,
    at: now,
    readAt: null,
  });
  const row = await db.select().from(chatMessages).where(eq(chatMessages.id, id)).get();
  if (!row) throw new Error('chat message vanished after insert');
  return toDto(row);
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
    .where(
      and(
        eq(chatMessages.businessId, thread.businessId),
        eq(chatMessages.courierId, thread.courierId),
        thread.orderId === null
          ? isNull(chatMessages.orderId)
          : eq(chatMessages.orderId, thread.orderId),
        eq(chatMessages.sender, other),
        isNull(chatMessages.readAt),
      ),
    )
    .returning({ id: chatMessages.id })
    .all();
  return updated.length;
}

export async function unreadCount(
  db: AppDb,
  thread: ChatThread,
  reader: 'dispatch' | 'courier',
): Promise<number> {
  const other = reader === 'dispatch' ? 'courier' : 'dispatch';
  const row = await db
    .select({ n: sql<number>`count(*)` })
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.businessId, thread.businessId),
        eq(chatMessages.courierId, thread.courierId),
        thread.orderId === null
          ? isNull(chatMessages.orderId)
          : eq(chatMessages.orderId, thread.orderId),
        eq(chatMessages.sender, other),
        isNull(chatMessages.readAt),
      ),
    )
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

export async function unreadOverview(db: AppDb, businessId: string) {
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
