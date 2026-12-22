import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOGO_MAX_CHARS, brandingInput, isLogoDataUrl } from '../../src/domain/branding';
import { LOGO_BOXES, parseGfa, type LogoSize } from '../../src/domain/gfa';
import {
  buildLabel,
  code128Width,
  toZpl,
  type LabelElement,
  type LabelSize,
} from '../../src/services/zpl';
import {
  LOGO_BOXES as WEB_BOXES,
  encodeGfa,
  fitBox,
  gfaPath,
  luminance,
  otsuThreshold,
  toBitmap,
} from '../../web/src/lib/zplLogo';

const SIZES = ['100x150', '100x50'] as const;
const data = {
  number: 2041,
  orderId: '9f3a1c7b-0000-4000-8000-000000000000',
  customer: 'Ana Prado',
  address: 'R. do Mercado, 10, Centro, Rio de Janeiro',
  pickup: 'CD Centro',
  note: 'Portão lateral',
  dueAt: Date.parse('2026-12-23T16:00:00Z'),
};

/** RGBA pixels from a picture: `#` black, `.` white, a space fully transparent black. */
const pixels = (...rows: string[]) =>
  new Uint8Array(
    [...rows.join('')].flatMap((c) =>
      c === '#' ? [0, 0, 0, 255] : c === '.' ? [255, 255, 255, 255] : [0, 0, 0, 0],
    ),
  );

const solid = (size: LogoSize) => {
  const { width, height } = LOGO_BOXES[size];
  return encodeGfa({ width, height, bits: new Uint8Array(width * height).fill(1) });
};

describe('^GFA conversion', () => {
  it('packs rows most significant bit first and pads them to whole bytes', () => {
    const bitmap = toBitmap(pixels('#........#', '.########.'), 10, 2);
    expect(encodeGfa(bitmap)).toBe('^GFA,4,4,2,80407F80');
    expect(parseGfa(encodeGfa(bitmap), '100x150')).toEqual({ width: 16, height: 2 });
  });

  it('lays transparency over white paper', () => {
    expect([...luminance(pixels(' #.'))]).toEqual([255, 0, 255]);
    expect(encodeGfa(toBitmap(pixels('  ##    '), 8, 1))).toBe('^GFA,1,1,1,30');
    // Half transparent black is a mid grey, not solid ink.
    expect([...luminance(new Uint8Array([0, 0, 0, 128]))]).toEqual([127]);
  });

  it('separates ink from paper with an automatic or a chosen threshold', () => {
    const grays = [30, 40, 35, 200, 210, 220];
    const rgba = new Uint8Array(grays.flatMap((g) => [g, g, g, 255]));
    const level = otsuThreshold(luminance(rgba));
    expect(level).toBeGreaterThanOrEqual(40);
    expect(level).toBeLessThan(200);
    expect([...toBitmap(rgba, 6, 1).bits]).toEqual([1, 1, 1, 0, 0, 0]);
    expect([...toBitmap(rgba, 6, 1, 32).bits]).toEqual([1, 0, 0, 0, 0, 0]);
    // Paper stays white even when the whole picture is almost white.
    expect([...toBitmap(pixels('....'), 4, 1).bits]).toEqual([0, 0, 0, 0]);
  });

  it('keeps the proportion inside each header box, matching the server limits', () => {
    expect(WEB_BOXES).toEqual(LOGO_BOXES);
    expect(fitBox(360, 128, LOGO_BOXES['100x150'])).toEqual({ width: 180, height: 64 });
    expect(fitBox(1000, 100, LOGO_BOXES['100x150'])).toEqual({ width: 180, height: 18 });
    expect(fitBox(100, 400, LOGO_BOXES['100x50'])).toEqual({ width: 14, height: 56 });
    for (const size of SIZES) {
      const gfa = solid(size);
      const { width, height } = LOGO_BOXES[size];
      const perRow = Math.ceil(width / 8);
      expect(gfa.startsWith(`^GFA,${perRow * height},${perRow * height},${perRow},`)).toBe(true);
      expect(parseGfa(gfa, size)).toEqual({ width: perRow * 8, height });
    }
  });

  it('draws the preview from the same dots', () => {
    expect(gfaPath('^GFA,4,4,2,80407F80')).toBe('M0 0h1v1h-1zM9 0h1v1h-1zM1 1h8v1h-8z');
  });
});

describe('ZPL injection guard', () => {
  const good = '^GFA,2,2,1,FF00';

  it.each([
    ['trailing format end', `${good}^XZ`],
    ['a second label', `${good}^XZ^XA^FO0,0^FDx^FS`],
    ['field origin', `^FO0,0${good}`],
    ['printer command', `${good}~JA`],
    ['lowercase hex', '^GFA,2,2,1,ff00'],
    ['lowercase command', '^gfa,2,2,1,FF00'],
    ['spaces', '^GFA,2,2,1,FF 00'],
    ['newline', `${good}\n`],
    ['other command', '^XA^XZ'],
    ['binary format', '^GFB,2,2,1,FF00'],
    ['byte counts that differ', '^GFA,2,3,1,FF00'],
    ['short data', '^GFA,2,2,1,FF'],
    ['long data', '^GFA,2,2,1,FF0000'],
    ['partial row', '^GFA,3,3,2,FF00FF'],
    ['zero bytes per row', '^GFA,2,2,0,FF00'],
    ['wider than the box', `^GFA,24,24,24,${'FF'.repeat(24)}`],
    ['taller than the box', `^GFA,65,65,1,${'FF'.repeat(65)}`],
  ])('refuses %s', (_name, value) => {
    expect(parseGfa(value, '100x150')).toBeNull();
    expect(toZpl(buildLabel(data, '100x150', 'en', { logo: value }))).toBe(
      toZpl(buildLabel(data, '100x150', 'en')),
    );
  });

  it('cannot be reached through the company name', () => {
    const zpl = toZpl(buildLabel(data, '100x150', 'en', { name: 'A^XZ~JA\\B' }));
    expect(zpl.match(/\^XZ/g)).toHaveLength(1);
    expect(zpl).not.toContain('~');
  });

  it('accepts only real PNG, JPEG or WebP data URLs within the limit', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 0]);
    const url = (mime: string, bytes: Buffer) => `data:${mime};base64,${bytes.toString('base64')}`;
    expect(isLogoDataUrl(url('image/png', png))).toBe(true);
    expect(isLogoDataUrl(url('image/jpeg', png))).toBe(false);
    expect(isLogoDataUrl(url('image/svg+xml', Buffer.from('<svg/>')))).toBe(false);
    expect(isLogoDataUrl(url('text/html', png))).toBe(false);
    expect(isLogoDataUrl('data:image/png;base64,iVBORw0K!!!!')).toBe(false);
    expect(isLogoDataUrl('data:image/png;base64,iVBORw0KGgo')).toBe(false);
    const huge = url('image/png', Buffer.concat([png, Buffer.alloc(LOGO_MAX_CHARS)]));
    expect(isLogoDataUrl(huge)).toBe(false);
  });

  it('wants the three logo fields together and nothing unknown', () => {
    expect(brandingInput.safeParse({ logoZpl100x150: good }).success).toBe(false);
    expect(brandingInput.safeParse({}).success).toBe(false);
    expect(brandingInput.safeParse({ includeLogo: true, zpl: '^XA' }).success).toBe(false);
    expect(brandingInput.safeParse({ companyName: 'x'.repeat(31) }).success).toBe(false);
  });
});

/** Rough ink box of an element, in dots. */
function box(e: LabelElement) {
  switch (e.type) {
    case 'text':
      return { x: e.x, y: e.y, w: e.width, h: e.h };
    case 'line':
      return { x: e.x, y: e.y, w: e.w, h: e.thickness };
    case 'code128':
      return { x: e.x, y: e.y, w: code128Width(e.value, e.module), h: e.height };
    case 'qr':
      // Version 2 symbol (25 modules) plus the 10 dots ZPL drops it by.
      return { x: e.x, y: e.y, w: 25 * e.magnification, h: 25 * e.magnification + 10 };
    case 'graphic':
      return { x: e.x, y: e.y, w: e.width, h: e.height };
  }
}

function collisions(size: LabelSize, name: string) {
  const label = buildLabel(data, size, 'pt-BR', { name, logo: solid(size) });
  const boxes = label.elements.map(box);
  const logo = boxes[label.elements.findIndex((e) => e.type === 'graphic')]!;
  expect(logo.x + logo.w).toBeLessThanOrEqual(label.width);
  expect(logo.y + logo.h).toBeLessThanOrEqual(label.height);
  const hits: string[] = [];
  boxes.forEach((a, i) =>
    boxes.slice(i + 1).forEach((b, j) => {
      const pair = [label.elements[i]!, label.elements[i + 1 + j]!];
      // Only the header changes; the rest is the existing layout.
      const header = pair.some((e) => e.type === 'graphic' || ('text' in e && e.text === name));
      if (header && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h)
        hits.push(JSON.stringify(pair.map((e) => e.type)));
    }),
  );
  return hits;
}

describe('labels with and without a logo', () => {
  it.each(SIZES)('prints exactly the standard %s label without branding', (size) => {
    const standard = readFileSync(`test/fixtures/label-${size}.zpl`, 'utf8');
    expect(toZpl(buildLabel(data, size, 'pt-BR'))).toBe(standard);
    expect(toZpl(buildLabel(data, size, 'pt-BR', { name: '', logo: null }))).toBe(standard);
  });

  it.each(SIZES)('adds the graphic to the %s header without covering anything', (size) => {
    const gfa = solid(size);
    const zpl = toZpl(buildLabel(data, size, 'pt-BR', { logo: gfa }));
    const origin = size === '100x150' ? '^FO40,28' : '^FO610,200';
    expect(zpl).toContain(`${origin}${gfa}^FS\n`);
    expect(zpl.match(/\^GFA/g)).toHaveLength(1);
    for (const name of ['RotaNow', 'Transportadora Serra Azul']) {
      const shown = name.split(' ')[0]!;
      expect(toZpl(buildLabel(data, size, 'pt-BR', { name, logo: gfa }))).toContain(shown);
      expect(collisions(size, name)).toEqual([]);
    }
  });
});
