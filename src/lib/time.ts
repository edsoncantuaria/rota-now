export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const TIMEZONE = 'America/Sao_Paulo';

/** Start of the local day (America/Sao_Paulo is UTC-3 all year since 2019). */
export function startOfLocalDay(at: number): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
  return Date.parse(`${parts}T00:00:00-03:00`);
}
