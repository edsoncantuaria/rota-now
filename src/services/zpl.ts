/*
 * Zebra ZPL II shipping labels for 203 dpi printers. One layout model in printer dots feeds both
 * the ZPL text and the on-screen preview, so the two cannot drift. Format notes: docs/labels.md.
 */

import { LOGO_BOXES, parseGfa } from '../domain/gfa';

export const LABEL_SIZES = {
  '100x150': { width: 799, height: 1199 },
  '100x50': { width: 799, height: 400 },
} as const;
export type LabelSize = keyof typeof LABEL_SIZES;
export const LABEL_LANGS = ['en', 'pt-BR', 'es'] as const;
export type LabelLang = (typeof LABEL_LANGS)[number];

export type LabelElement =
  | { type: 'text'; x: number; y: number; h: number; width: number; text: string }
  | { type: 'line'; x: number; y: number; w: number; thickness: number }
  | { type: 'code128'; x: number; y: number; height: number; module: number; value: string }
  | { type: 'qr'; x: number; y: number; magnification: number; value: string }
  | { type: 'graphic'; x: number; y: number; width: number; height: number; gfa: string };

export interface LabelData {
  number: number;
  orderId: string;
  customer: string;
  address: string;
  pickup: string;
  note: string;
  dueAt: number;
}

/** Company branding of the header; absent fields keep the standard layout. */
export interface LabelBrand {
  name?: string;
  /** `^GFA` field already sized for the label. */
  logo?: string | null;
}

export interface Label {
  code: string;
  size: LabelSize;
  width: number;
  height: number;
  elements: LabelElement[];
}

/**
 * The stable load code printed in the barcode and the QR: it derives only from the order, so a
 * reprint is identical and the courier app can check it offline.
 */
export const labelCode = (order: { number: number; id: string }): string =>
  `RN1-${order.number}-${order.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;

/** `^` and `~` start ZPL commands and `\` is the field-block escape: none may come from data. */
export const sanitizeZpl = (value: string): string =>
  value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f^~\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const WORDS = {
  en: { to: 'DELIVER TO', from: 'PICKUP', due: 'DUE', note: 'NOTE' },
  'pt-BR': { to: 'ENTREGAR PARA', from: 'COLETA', due: 'PRAZO', note: 'OBS.' },
  es: { to: 'ENTREGAR A', from: 'RECOGIDA', due: 'LÍMITE', note: 'NOTA' },
} as const;

/** Average advance of the printer's scalable font 0, as a share of its height. */
export const CHAR_WIDTH = 0.52;

export const textWidth = (text: string, h: number): number =>
  Math.round(text.length * h * CHAR_WIDTH);

/** Greedy wrap into at most `lines` rows; what does not fit ends in an ellipsis. */
export function wrap(value: string, h: number, width: number, lines: number): string[] {
  const max = Math.max(1, Math.floor(width / (h * CHAR_WIDTH)));
  const rows: string[] = [];
  let row = '';
  for (const word of sanitizeZpl(value).split(' ').filter(Boolean)) {
    const next = row ? `${row} ${word}` : word;
    if (next.length <= max) {
      row = next;
      continue;
    }
    if (row) rows.push(row);
    row = word;
    while (row.length > max) {
      rows.push(row.slice(0, max));
      row = row.slice(max);
    }
  }
  if (row) rows.push(row);
  if (rows.length <= lines) return rows;
  const kept = rows.slice(0, lines);
  kept[lines - 1] = `${kept[lines - 1]!.slice(0, max - 1)}…`;
  return kept;
}

/** Modules of a Code 128 symbol in subset B: start, data, checksum and stop. */
export const code128Width = (value: string, module: number): number =>
  (11 * value.length + 35) * module;

function text(
  x: number,
  y: number,
  h: number,
  value: string,
  width: number,
  lines = 1,
): LabelElement[] {
  return wrap(value, h, width, lines).map((row, i) => ({
    type: 'text' as const,
    x,
    y: y + i * Math.round(h * 1.15),
    h,
    width: Math.min(width, textWidth(row, h)),
    text: row,
  }));
}

const dueText = (at: number, lang: LabelLang): string =>
  new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : lang, {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(at);

const rule = (y: number): LabelElement => ({ type: 'line', x: 30, y, w: 739, thickness: 3 });

/** The logo, centred vertically in its box; a field that does not validate is left out. */
function graphic(x: number, y: number, size: LabelSize, gfa: string): LabelElement[] {
  const parsed = parseGfa(gfa, size);
  if (!parsed) return [];
  const free = LOGO_BOXES[size].height - parsed.height;
  return [{ type: 'graphic', x, y: y + Math.floor(free / 2), ...parsed, gfa }];
}

function tallHeader(brand: LabelBrand): LabelElement[] {
  const name = sanitizeZpl(brand.name ?? '') || 'RotaNow';
  const logo = brand.logo ? graphic(40, 28, '100x150', brand.logo) : [];
  if (logo.length) return [...logo, ...text(40, 108, 26, name, 420)];
  return name === 'RotaNow' ? text(40, 46, 44, name, 300) : text(40, 46, 44, name, 420, 2);
}

function shortBrand(brand: LabelBrand): LabelElement[] {
  const name = sanitizeZpl(brand.name ?? '') || 'RotaNow';
  const logo = brand.logo ? graphic(610, 200, '100x50', brand.logo) : [];
  const lines = name === 'RotaNow' ? 1 : 2;
  return [
    ...logo,
    ...text(610, logo.length ? 266 : 200, 22, name, name === 'RotaNow' ? 160 : 170, lines),
  ];
}

function tall(data: LabelData, code: string, lang: LabelLang, brand: LabelBrand): LabelElement[] {
  const w = WORDS[lang];
  const barWidth = code128Width(code, 3);
  return [
    ...tallHeader(brand),
    ...text(470, 34, 96, `R-${data.number}`, 300),
    rule(160),
    ...text(40, 190, 28, w.to, 700),
    ...text(40, 236, 56, data.customer, 720, 2),
    ...text(40, 376, 40, data.address, 720, 4),
    rule(580),
    ...text(40, 606, 26, w.from, 700),
    ...text(40, 642, 36, data.pickup, 720),
    ...text(40, 700, 26, w.due, 200),
    ...text(40, 736, 40, dueText(data.dueAt, lang), 300),
    ...(data.note
      ? [...text(360, 700, 26, w.note, 400), ...text(360, 736, 28, data.note, 400, 2)]
      : []),
    rule(810),
    {
      type: 'code128',
      x: Math.round((LABEL_SIZES['100x150'].width - barWidth) / 2),
      y: 836,
      height: 130,
      module: 3,
      value: code,
    },
    { type: 'qr', x: 40, y: 990, magnification: 7, value: code },
    ...text(250, 1040, 40, code, 520),
    ...text(250, 1096, 28, `R-${data.number} · ${data.customer}`, 520),
  ];
}

function short(data: LabelData, code: string, lang: LabelLang, brand: LabelBrand): LabelElement[] {
  return [
    ...text(30, 24, 60, `R-${data.number}`, 300),
    ...text(300, 40, 26, `${WORDS[lang].due} ${dueText(data.dueAt, lang)}`, 260),
    ...text(30, 102, 34, data.customer, 540),
    ...text(30, 148, 26, data.address, 540, 3),
    { type: 'code128', x: 30, y: 250, height: 100, module: 2, value: code },
    ...text(30, 362, 24, code, 500),
    { type: 'qr', x: 610, y: 30, magnification: 6, value: code },
    ...shortBrand(brand),
  ];
}

export function buildLabel(
  data: LabelData,
  size: LabelSize,
  lang: LabelLang = 'en',
  brand: LabelBrand = {},
): Label {
  const code = labelCode({ number: data.number, id: data.orderId });
  const layout = size === '100x150' ? tall : short;
  return { code, size, ...LABEL_SIZES[size], elements: layout(data, code, lang, brand) };
}

function field(element: LabelElement): string {
  const at = `^FO${element.x},${element.y}`;
  switch (element.type) {
    case 'text':
      return `${at}^A0N,${element.h},${element.h}^FD${element.text}^FS`;
    case 'line':
      return `${at}^GB${element.w},${element.thickness},${element.thickness}^FS`;
    case 'code128':
      // `>:` starts subset B, the same subset the preview draws.
      return `${at}^BY${element.module}^BCN,${element.height},N,N,N^FD>:${element.value}^FS`;
    case 'qr':
      return `${at}^BQN,2,${element.magnification}^FDQA,${element.value}^FS`;
    case 'graphic':
      return `${at}${element.gfa}^FS`;
  }
}

export const toZpl = (label: Label): string =>
  [
    '^XA',
    '^CI28',
    `^PW${label.width}`,
    `^LL${label.height}`,
    '^LH0,0',
    ...label.elements.map(field),
    '^XZ',
    '',
  ].join('\n');
