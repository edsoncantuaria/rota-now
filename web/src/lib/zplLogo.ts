/*
 * Turns a logo file into the 1-bit graphics a Zebra printer at 203 dpi draws (ZPL II `^GFA`).
 * The pixel functions are pure; only `convertLogo` needs a browser.
 */

export const LOGO_BOXES = {
  '100x150': { width: 180, height: 64 },
  '100x50': { width: 160, height: 56 },
} as const;
const PREVIEW_BOX = { width: 320, height: 120 };
export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'];
export const LOGO_FILE_MAX_BYTES = 2 * 1024 * 1024;
/** Same limit the server applies to the preview data URL. */
const PREVIEW_MAX_CHARS = 150 * 1024;
/** Near-white never prints, whatever threshold the histogram suggests. */
const PAPER = 250;

export interface Bitmap {
  width: number;
  height: number;
  /** One entry per dot, row by row; 1 prints black. */
  bits: Uint8Array;
}

export type LogoProblem = 'type' | 'size' | 'unreadable' | 'blank';

export class LogoError extends Error {
  constructor(readonly problem: LogoProblem) {
    super(problem);
  }
}

/** The largest size with the same proportion that fits the box. */
export function fitBox(width: number, height: number, box: { width: number; height: number }) {
  const scale = Math.min(box.width / width, box.height / height);
  return {
    width: Math.max(1, Math.min(box.width, Math.round(width * scale))),
    height: Math.max(1, Math.min(box.height, Math.round(height * scale))),
  };
}

/** Luminance of each RGBA pixel laid over white paper, so transparency never prints black. */
export function luminance(rgba: Uint8ClampedArray | Uint8Array): Uint8Array {
  const out = new Uint8Array(rgba.length / 4);
  for (let i = 0; i < out.length; i += 1) {
    const [r = 0, g = 0, b = 0, a = 0] = rgba.subarray(i * 4, i * 4 + 4);
    const ink = 0.299 * r + 0.587 * g + 0.114 * b;
    out[i] = Math.round((ink * a + 255 * (255 - a)) / 255);
  }
  return out;
}

/** Otsu's method: the level that best separates the dark pixels from the light ones. */
export function otsuThreshold(values: Uint8Array): number {
  const histogram = new Array<number>(256).fill(0);
  let sum = 0;
  for (const value of values) {
    histogram[value]! += 1;
    sum += value;
  }
  let best = 127;
  let bestVariance = 0;
  let below = 0;
  let belowSum = 0;
  for (let level = 0; level < 256; level += 1) {
    below += histogram[level]!;
    belowSum += level * histogram[level]!;
    const above = values.length - below;
    if (below === 0 || above === 0) continue;
    const gap = belowSum / below - (sum - belowSum) / above;
    const variance = below * above * gap * gap;
    if (variance > bestVariance) {
      best = level;
      bestVariance = variance;
    }
  }
  return best;
}

export function toBitmap(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  threshold?: number,
): Bitmap {
  const values = luminance(rgba);
  const limit = Math.min(threshold ?? otsuThreshold(values), PAPER - 1);
  return { width, height, bits: values.map((value) => (value <= limit ? 1 : 0)) };
}

/** `^GFA,bytes,bytes,bytesPerRow,HEX`: most significant bit first, rows padded to whole bytes. */
export function encodeGfa({ width, height, bits }: Bitmap): string {
  const bytesPerRow = Math.ceil(width / 8);
  let hex = '';
  for (let y = 0; y < height; y += 1)
    for (let column = 0; column < bytesPerRow; column += 1) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit += 1) {
        const x = column * 8 + bit;
        if (x < width && bits[y * width + x]) byte |= 0x80 >> bit;
      }
      hex += byte.toString(16).padStart(2, '0').toUpperCase();
    }
  const total = bytesPerRow * height;
  return `^GFA,${total},${total},${bytesPerRow},${hex}`;
}

/** SVG path of the black dots of a `^GFA` field, one rectangle per horizontal run. */
export function gfaPath(gfa: string): string {
  const [, , , perRow = '0', hex = ''] = gfa.split(',');
  const width = Number(perRow) * 8;
  const rows = width ? (hex.length * 4) / width : 0;
  const dark = (x: number, y: number) => {
    const at = y * width + x;
    return (parseInt(hex[at >> 2]!, 16) & (8 >> (at & 3))) !== 0;
  };
  let path = '';
  for (let y = 0; y < rows; y += 1)
    for (let x = 0; x < width; x += 1) {
      if (!dark(x, y)) continue;
      let end = x + 1;
      while (end < width && dark(end, y)) end += 1;
      path += `M${x} ${y}h${end - x}v1h${x - end}z`;
      x = end;
    }
  return path;
}

function draw(image: HTMLImageElement, box: { width: number; height: number }) {
  const size = fitBox(image.naturalWidth, image.naturalHeight, box);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new LogoError('unreadable');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, size.width, size.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, size.width, size.height);
  return { canvas, context, ...size };
}

async function decode(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new LogoError('unreadable');
    return image;
  } catch {
    throw new LogoError('unreadable');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function graphicFor(image: HTMLImageElement, box: { width: number; height: number }): string {
  const { context, width, height } = draw(image, box);
  const bitmap = toBitmap(context.getImageData(0, 0, width, height).data, width, height);
  if (!bitmap.bits.includes(1)) throw new LogoError('blank');
  return encodeGfa(bitmap);
}

/** The request body of a new logo: a small preview image plus one graphic per label size. */
export async function convertLogo(file: File) {
  if (!LOGO_TYPES.includes(file.type)) throw new LogoError('type');
  if (file.size > LOGO_FILE_MAX_BYTES) throw new LogoError('size');
  const image = await decode(file);
  const { canvas } = draw(image, PREVIEW_BOX);
  const png = canvas.toDataURL('image/png');
  return {
    logoDataUrl: png.length <= PREVIEW_MAX_CHARS ? png : canvas.toDataURL('image/jpeg', 0.85),
    logoZpl100x150: graphicFor(image, LOGO_BOXES['100x150']),
    logoZpl100x50: graphicFor(image, LOGO_BOXES['100x50']),
  };
}
