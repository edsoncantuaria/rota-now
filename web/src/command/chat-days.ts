/** "Today", "Yesterday" or the date, in the reader's local calendar. */
export function dayLabel(
  at: number,
  now: number,
  locale: string,
  today: string,
  yesterday: string,
): string {
  const start = (ms: number): number => new Date(ms).setHours(0, 0, 0, 0);
  const days = Math.round((start(now) - start(at)) / 86_400_000);
  if (days === 0) return today;
  if (days === 1) return yesterday;
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
  }).format(at);
}
