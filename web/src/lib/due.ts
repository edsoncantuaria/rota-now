/** Today or tomorrow at HH:MM, in the dispatcher's clock; null when the text is not a time. */
export function dueFrom(day: 'today' | 'tomorrow', clock: string, now: number): number | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(clock.trim());
  if (!match) return null;
  const date = new Date(now);
  date.setDate(date.getDate() + (day === 'tomorrow' ? 1 : 0));
  return date.setHours(Number(match[1]), Number(match[2]), 0, 0);
}
