import type { Order } from '../lib/types';
import { isOpen } from './sequence';

export type Filter = 'all' | 'pending' | 'moving' | 'late' | 'failed' | 'done';

export const FILTERS: Filter[] = ['all', 'pending', 'moving', 'late', 'failed', 'done'];

export const CLOSED = ['delivered', 'failed', 'canceled'];

export function matches(order: Order, filter: Filter): boolean {
  if (filter === 'done') return CLOSED.includes(order.storedStatus);
  if (filter === 'failed') return order.storedStatus === 'failed';
  if (!isOpen(order)) return false;
  if (filter === 'pending') return order.storedStatus === 'pending';
  if (filter === 'moving') return order.storedStatus !== 'pending';
  if (filter === 'late') return order.status === 'late';
  return true;
}
