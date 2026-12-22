/** Order events a company can subscribe to. */
export const WEBHOOK_EVENTS = [
  'order.created',
  'order.assigned',
  'order.picked_up',
  'order.delivered',
  'order.failed',
  'order.rescheduled',
  'order.canceled',
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];
