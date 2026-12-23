import { describe, expect, it } from 'vitest';
import { dayLabel } from '../../web/src/command/chat-days';

describe('chat day separators', () => {
  const now = new Date(2026, 11, 23, 9, 0).getTime();
  const label = (at: Date) => dayLabel(at.getTime(), now, 'pt-BR', 'Hoje', 'Ontem');

  it('names today and yesterday by the calendar, not by 24 hour blocks', () => {
    expect(label(new Date(2026, 11, 23, 0, 1))).toBe('Hoje');
    expect(label(new Date(2026, 11, 22, 23, 59))).toBe('Ontem');
  });

  it('writes the date for anything older', () => {
    expect(label(new Date(2026, 11, 20, 12, 0))).toContain('20/12');
  });
});
