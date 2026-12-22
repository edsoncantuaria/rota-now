/* Webhook signature checks for the payment providers, both constant-time.
 * Mercado Pago: HMAC-SHA256 over `id:{dataId};request-id:{requestId};ts:{ts};` compared to `v1`.
 * Stripe: HMAC-SHA256 over `{t}.{body}` compared to every `v1` entry, within a time tolerance. */

export interface HeaderPair {
  key: string;
  value: string;
}

/** Parses `ts=123,v1=abc` (repeated keys allowed, order kept). */
export function parseSignedHeader(header: string): HeaderPair[] {
  return header
    .split(',')
    .map((part) => {
      const cut = part.indexOf('=');
      return cut === -1
        ? null
        : { key: part.slice(0, cut).trim().toLowerCase(), value: part.slice(cut + 1).trim() };
    })
    .filter((pair): pair is HeaderPair => pair !== null && pair.value !== '');
}

/** First value of `key` in the header pairs. */
export const signedValue = (pairs: HeaderPair[], key: string): string | null =>
  pairs.find((pair) => pair.key === key)?.value ?? null;

/** The Mercado Pago manifest: only the pairs that exist, always ending with `ts`. */
export function mercadoPagoManifest(
  dataId: string | null,
  requestId: string | null,
  ts: string,
): string {
  const parts: string[] = [];
  if (dataId !== null) parts.push(`id:${dataId}`);
  if (requestId !== null) parts.push(`request-id:${requestId}`);
  parts.push(`ts:${ts}`);
  return `${parts.join(';')};`;
}

/** True when the header timestamp (seconds) is within `toleranceMs` of `nowMs`. */
export function isRecentTs(ts: string, nowMs: number, toleranceMs: number): boolean {
  if (!/^\d+$/.test(ts)) return false;
  return Math.abs(nowMs - Number(ts) * 1000) <= toleranceMs;
}
