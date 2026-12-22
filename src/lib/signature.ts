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

/* POD handwritten signature: PNG or SVG data URL, bounded in size and stripped of active content. */
export const SIGNATURE_MAX_BYTES = 128 * 1024;
export type SignatureType = 'image/png' | 'image/svg+xml';

const DATA_URL = /^data:(image\/(?:png|svg\+xml))(?:;charset=[^;,]+)?;base64,([A-Za-z0-9+/=\s]+)$/i;

/** Validates and normalises a POD signature data URL, returning null when malformed or unsafe. */
export function validatePodSignature(
  input: string,
): { type: SignatureType; base64: string } | null {
  const match = DATA_URL.exec(input.trim());
  if (!match) return null;
  const declared = (match[1] ?? '').toLowerCase();
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    const binary = atob((match[2] ?? '').replace(/\s+/g, ''));
    bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  } catch {
    return null;
  }
  if (bytes.length === 0 || bytes.length > SIGNATURE_MAX_BYTES) return null;
  if (declared === 'image/png') {
    if (
      bytes.length < 12 ||
      bytes[0] !== 0x89 ||
      bytes[1] !== 0x50 ||
      bytes[2] !== 0x4e ||
      bytes[3] !== 0x47 ||
      bytes[4] !== 0x0d ||
      bytes[5] !== 0x0a ||
      bytes[6] !== 0x1a ||
      bytes[7] !== 0x0a
    )
      return null;
  } else {
    const svg = new TextDecoder().decode(bytes).trim();
    if (!/^<\?xml[^>]*\?>\s*<svg[\s>]/i.test(svg) && !/^<svg[\s>]/i.test(svg)) return null;
    if (/<script[\s>]/i.test(svg) || /<foreignObject[\s>]/i.test(svg) || /<iframe[\s>]/i.test(svg))
      return null;
    if (/\son[a-z]+\s*=/i.test(svg) || /javascript\s*:/i.test(svg)) return null;
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return {
    type: declared as SignatureType,
    base64: btoa(binary),
  };
}
