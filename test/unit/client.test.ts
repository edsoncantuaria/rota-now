import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../../public/js/i18n/en.js';
import es from '../../public/js/i18n/es.js';
import ptBR from '../../public/js/i18n/pt-BR.js';
import { partial } from '../../public/js/live-style.js';
import { createQueue } from '../../public/js/queue.js';
import { buildMessage, smtpConfig } from '../../src/services/mail';

const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
};
type Point = { id: string };

describe('offline position queue', () => {
  it('keeps what was not confirmed and never repeats what was', async () => {
    const queue = createQueue(memory());
    for (let i = 0; i < 120; i += 1) queue.push({ id: `p${i}` });
    queue.push({ id: 'p0' });
    expect(queue.size()).toBe(120);
    const delivered: string[] = [];
    let calls = 0;
    const flaky = async (batch: Point[]) => {
      calls += 1;
      if (calls === 2) throw new Error('offline');
      delivered.push(...batch.map((p) => p.id));
    };
    expect(await queue.flush(flaky)).toBe(50);
    expect(queue.size()).toBe(70);
    expect(await queue.flush(flaky)).toBe(70);
    expect(new Set(delivered).size).toBe(120);
    expect(delivered).toHaveLength(120);
  });

  it('survives a new instance over the same storage and caps its size', () => {
    const storage = memory();
    const queue = createQueue(storage);
    for (let i = 0; i < 1005; i += 1) queue.push({ id: `p${i}` });
    expect(createQueue(storage).size()).toBe(1000);
  });
});

describe('translations', () => {
  const dictionaries: Record<string, Record<string, string>> = { en, es, 'pt-BR': ptBR };
  const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();
  const keys = Object.keys(ptBR).sort();

  it.each(Object.entries(dictionaries))(
    '%s has every key with text and the same variables',
    (_lang, dictionary) => {
      expect(Object.keys(dictionary).sort()).toEqual(keys);
      for (const key of keys) {
        expect(dictionary[key]?.trim(), key).toBeTruthy();
        expect(placeholders(dictionary[key] ?? ''), key).toBe(
          placeholders((ptBR as Record<string, string>)[key] ?? ''),
        );
      }
    },
  );

  it('covers every key used by the pages', () => {
    const pages = ['index', 'painel', 'historico', 'equipe', 'app', 'entrar', '404'];
    const used = pages.flatMap((page) =>
      [...readFileSync(`public/${page}.html`, 'utf8').matchAll(/data-i18n="([^"]+)"/g)].map(
        (m) => m[1] ?? '',
      ),
    );
    expect(used.filter((key) => !keys.includes(key))).toEqual([]);
  });
});

describe('map trail', () => {
  it('cuts the route at the covered share', () => {
    const route = [
      [0, 0],
      [10, 0],
      [10, 10],
    ];
    expect(partial(route, 0.25)).toEqual([
      [0, 0],
      [5, 0],
    ]);
    expect(partial(route, 0.75)).toEqual([
      [0, 0],
      [10, 0],
      [10, 5],
    ]);
    expect(partial(route, 1)).toEqual(route);
  });
});

describe('map style', () => {
  const city = {
    origin: { lat: -22.9, lng: -43.22 },
    metersPerUnit: 2.7,
    size: { width: 1600, height: 1000 },
    grid: { x: [90, 240], y: [80, 210] },
    streetsH: ['A', 'B'],
    streetsV: ['C', 'D'],
    regions: [],
  };
  const view = {
    lngLat: ([x, y]: [number, number]) => [x, y],
    zoomAt: () => 10,
  };

  it('draws the city itself without tiles', async () => {
    const { baseStyle } = await import('../../public/js/live-style.js');
    const style = baseStyle(city, view);
    expect(style.sources.blocks).toBeTruthy();
    expect(style.layers[0].id).toBe('ground');
  });

  it('puts the raster tiles under the plan when the deployment configures them', async () => {
    const { baseStyle } = await import('../../public/js/live-style.js');
    const style = baseStyle(
      { ...city, tiles: { url: 'http://tiles.test/{z}/{x}/{y}.png', attribution: '© OSM' } },
      view,
    );
    expect(style.sources.tiles).toMatchObject({ type: 'raster', tileSize: 256 });
    expect(style.layers[0]).toMatchObject({ id: 'tiles', type: 'raster' });
    expect(style.sources.blocks).toBeUndefined();
    expect(style.layers.map((l) => l.id)).toContain('plan');
    expect(style.layers.map((l) => l.id)).toContain('trail');
  });
});

describe('outgoing e-mail', () => {
  const env = {
    SMTP_HOST: 'smtp.example.com',
    SMTP_PORT: '587',
    SMTP_USER: 'rodek',
    SMTP_PASS: 'secret',
    SMTP_FROM: 'Rodek <no-reply@rodek.test>',
  };
  const config = smtpConfig({ ...env } as never);

  it('is off without host and from, and reads the port when set', () => {
    expect(smtpConfig({} as never)).toBeNull();
    expect(smtpConfig({ SMTP_HOST: 'h', SMTP_FROM: 'a@b.co' } as never)).toMatchObject({
      host: 'h',
      port: 587,
    });
    expect(config).toMatchObject({ host: 'smtp.example.com', port: 587, user: 'rodek' });
  });

  it('builds an RFC 5322 message with the envelope and CRLF endings', () => {
    const message = buildMessage(config!, {
      to: 'ana@example.com',
      subject: 'Redefinição de senha',
      text: 'linha 1\nlinha 2',
    });
    const lines = message.split('\r\n');
    expect(lines[0]).toBe('From: Rodek <no-reply@rodek.test>');
    expect(lines[1]).toBe('To: ana@example.com');
    expect(lines[2]).toContain('Subject: =?utf-8?Q?Redefini');
    expect(lines).toContain('MIME-Version: 1.0');
    expect(message).toContain('Content-Type: text/plain; charset=utf-8');
    expect(message.endsWith('linha 1\r\nlinha 2')).toBe(true);
  });

  it('keeps ASCII subjects untouched', () => {
    const message = buildMessage(config!, {
      to: 'a@example.com',
      subject: 'Reset your Rodek password',
      text: 'link',
    });
    expect(message).toContain('Subject: Reset your Rodek password');
  });
});
