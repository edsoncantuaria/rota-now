import type { payments } from '../db/schema';

export type PaymentRow = typeof payments.$inferSelect;

/** What the dispatcher and the receipt see of a charge; the provider refs stay internal. */
export function toPaymentDto(row: PaymentRow) {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    method: row.method,
    installments: row.installments,
    amountCents: row.amountCents,
    currency: row.currency,
    checkoutUrl: row.checkoutUrl,
    pixCode: row.pixCode,
    createdAt: row.createdAt,
  };
}
