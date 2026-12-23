/**
 * Voice messages: recorded mono at about 32 kbps, so three minutes stay under the limit. The limit
 * keeps the base64 text inside the 2 MB a database row may hold.
 */
import { base64ToBytes } from './photo';

export const AUDIO_MAX_BYTES = 1024 * 1024;
export const AUDIO_MAX_MS = 180_000;

export type AudioType = 'audio/mp4' | 'audio/aac' | 'audio/webm' | 'audio/ogg';

const ascii = (bytes: Uint8Array, from: number, to: number): string =>
  String.fromCharCode(...bytes.subarray(from, to));

/** The bytes decide the type; the declared one is only the envelope. */
export function sniffAudio(bytes: Uint8Array): AudioType | null {
  if (bytes.length < 12) return null;
  if (ascii(bytes, 4, 8) === 'ftyp') return 'audio/mp4';
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3)
    return 'audio/webm';
  if (ascii(bytes, 0, 4) === 'OggS') return 'audio/ogg';
  if (bytes[0] === 0xff && (bytes[1] === 0xf1 || bytes[1] === 0xf9)) return 'audio/aac';
  return null;
}

export type ParsedAudio =
  | { ok: true; data: string; type: AudioType }
  | { ok: false; error: 'invalid_audio' | 'audio_too_large' };

/** Accepts `data:audio/...;base64,...` (codec parameters allowed). */
export function parseAudioDataUrl(value: string): ParsedAudio {
  const match = /^data:audio\/[\w.+-]+(?:;codecs=[\w.,"-]+)?;base64,([A-Za-z0-9+/]+={0,2})$/.exec(
    value,
  );
  const data = match?.[1];
  if (!data) return { ok: false, error: 'invalid_audio' };
  if ((data.length * 3) / 4 - 2 > AUDIO_MAX_BYTES) return { ok: false, error: 'audio_too_large' };
  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(data);
  } catch {
    return { ok: false, error: 'invalid_audio' };
  }
  if (bytes.length > AUDIO_MAX_BYTES) return { ok: false, error: 'audio_too_large' };
  const type = sniffAudio(bytes);
  return type ? { ok: true, data, type } : { ok: false, error: 'invalid_audio' };
}
