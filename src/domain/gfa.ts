/*
 * The only ZPL a client may supply: one `^GFA` graphic field per label size. Everything here is
 * checked before storing and again before it is written into a label.
 */

export const LOGO_BOXES = {
  '100x150': { width: 180, height: 64 },
  '100x50': { width: 160, height: 56 },
} as const;
export type LogoSize = keyof typeof LOGO_BOXES;

export interface Gfa {
  /** Printed width, always a multiple of 8: rows are padded to whole bytes. */
  width: number;
  height: number;
}

const FIELD = /^\^GFA,(\d+),(\d+),(\d+),([0-9A-F]+)$/;

/** Dimensions of a well-formed, coherent field that fits the header of this size; otherwise null. */
export function parseGfa(value: string, size: LogoSize): Gfa | null {
  const box = LOGO_BOXES[size];
  const maxBytesPerRow = Math.ceil(box.width / 8);
  // Longest valid field: the hex data plus a short prefix. Checked before running the pattern.
  if (value.length > maxBytesPerRow * box.height * 2 + 32) return null;
  const match = FIELD.exec(value);
  if (!match) return null;
  const [, sent, total, perRow, hex] = match;
  const bytes = Number(total);
  const bytesPerRow = Number(perRow);
  if (Number(sent) !== bytes || bytesPerRow < 1 || bytesPerRow > maxBytesPerRow) return null;
  if (bytes < bytesPerRow || bytes % bytesPerRow !== 0 || hex!.length !== bytes * 2) return null;
  const height = bytes / bytesPerRow;
  return height > box.height ? null : { width: bytesPerRow * 8, height };
}
