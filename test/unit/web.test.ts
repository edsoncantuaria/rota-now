import { describe, expect, it } from 'vitest';
import { courierSequence } from '../../web/src/command/sequence';
import { trailAt } from '../../web/src/command/trail';
import { en } from '../../web/src/i18n/en';
import { es } from '../../web/src/i18n/es';
import { pt } from '../../web/src/i18n/pt';
import { formatDistance, formatDuration, parseClock } from '../../web/src/lib/format';
import { bearing, cluster, interpolate, pointAlong } from '../../web/src/lib/geo';
import { detectFormat } from '../../web/src/lib/import';
import type { Order } from '../../web/src/lib/types';
import { draftFromOrders, emptyDraft, placeAt, toPlanRequest } from '../../web/src/planner/model';

const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();

describe('translations', () => {
  it.each([
    ['pt-BR', pt],
    ['es', es],
  ])('%s has every key with the same placeholders as English', (_name, dictionary) => {
    for (const [key, english] of Object.entries(en)) {
      const text = dictionary[key as keyof typeof en];
      expect(text?.trim(), key).toBeTruthy();
      expect(placeholders(text), key).toBe(placeholders(english));
    }
    expect(Object.keys(dictionary)).toHaveLength(Object.keys(en).length);
  });

  it('keeps the copy out of the first person', () => {
    const firstPerson = {
      en: /\b(we|our|us|my)\b/i,
      pt: /(^|[^\p{L}])(nós|nosso|nossa|meu|minha|eu)(?![\p{L}])/iu,
      es: /(^|[^\p{L}])(nosotros|nuestro|nuestra|yo|mi|mis)(?![\p{L}])/iu,
    };
    // Button names the product owner asked for: they speak of the person pressing them.
    const asked = new Set(['location.mine', 'location.use']);
    for (const [name, dictionary] of [
      ['en', en],
      ['pt', pt],
      ['es', es],
    ] as const)
      for (const [key, text] of Object.entries(dictionary).filter(([key]) => !asked.has(key)))
        expect(firstPerson[name].test(text), `${name} ${key}: ${text}`).toBe(false);
  });
});

describe('formatting', () => {
  it('formats distances and durations', () => {
    expect(formatDistance(840, 'en')).toBe('840 m');
    expect(formatDistance(12_340, 'pt-BR')).toBe('12,3 km');
    expect(formatDuration(59 * 60)).toBe('59 min');
    expect(formatDuration(65 * 60)).toBe('1 h 05');
  });

  it('reads HH:MM on the given day and rejects anything else', () => {
    const base = new Date(2026, 4, 10, 8, 0).getTime();
    expect(parseClock('14:30', base)).toBe(new Date(2026, 4, 10, 14, 30).getTime());
    for (const bad of ['', '24:00', '9:7', 'noon']) expect(parseClock(bad, base)).toBeNull();
  });
});

describe('map math', () => {
  it('eases between two positions and clamps the ends', () => {
    const a = { lat: 0, lng: 0 };
    const b = { lat: 10, lng: 20 };
    expect(interpolate(a, b, 0)).toEqual(a);
    expect(interpolate(a, b, 2)).toEqual(b);
    expect(interpolate(a, b, 0.5).lat).toBeGreaterThan(5);
  });

  it('walks a polyline by share of its length', () => {
    const line: [number, number][] = [
      [0, 0],
      [0.01, 0],
      [0.01, 0.01],
    ];
    expect(pointAlong(line, 0.25).lng).toBeCloseTo(0.005, 4);
    expect(pointAlong(line, 0.75).lat).toBeCloseTo(0.005, 4);
    expect(pointAlong(line, 1)).toEqual({ lat: 0.01, lng: 0.01 });
  });

  it('points the courier arrow toward the next fix', () => {
    expect(bearing({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(0, 1);
    expect(bearing({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(90, 1);
  });

  it('groups only the stops that would overlap on screen', () => {
    const project = (p: { lat: number; lng: number }) => ({ x: p.lng, y: p.lat });
    const groups = cluster(
      [
        { lat: 0, lng: 0 },
        { lat: 0, lng: 10 },
        { lat: 0, lng: 100 },
      ],
      project,
      26,
    );
    expect(groups.map((g) => g.items.length)).toEqual([2, 1]);
  });

  it('interpolates the replay between GPS fixes', () => {
    const trail = [
      { lat: 0, lng: 0, at: 0 },
      { lat: 10, lng: 0, at: 1000 },
    ];
    expect(trailAt(trail, 500)).toEqual({ lat: 5, lng: 0 });
    expect(trailAt(trail, 9000)).toEqual(trail[1]);
  });
});

const order = (id: string, storedStatus: Order['storedStatus'], assignedAt: number): Order =>
  ({
    id,
    label: `R-${id}`,
    customer: id,
    storedStatus,
    assignedAt,
    createdAt: assignedAt,
    courier: { id: 'c1' },
    store: { id: 's', name: 'Store', lat: 1, lng: 1 },
    dest: { lat: 2, lng: 2 },
  }) as Order;

describe('courier sequence', () => {
  const orders = [
    order('b', 'assigned', 2),
    order('a', 'picked_up', 1),
    order('z', 'delivered', 0),
  ];

  it('puts each pickup before its delivery and drops finished orders', () => {
    expect(courierSequence('c1', orders).map((s) => s.key)).toEqual([
      'a:dropoff',
      'b:pickup',
      'b:dropoff',
    ]);
  });

  it('follows the order of a route that was sent', () => {
    const plan = [
      { type: 'pickup' as const, orderId: 'b' },
      { type: 'dropoff' as const, orderId: 'b' },
      { type: 'dropoff' as const, orderId: 'a' },
    ];
    expect(courierSequence('c1', orders, plan).map((s) => s.key)).toEqual([
      'b:pickup',
      'b:dropoff',
      'a:dropoff',
    ]);
  });
});

describe('planner request', () => {
  const now = new Date(2026, 4, 10, 8, 0).getTime();
  const ready = () => ({
    ...emptyDraft(),
    start: placeAt({ lat: -22.9, lng: -43.1 }, 'A'),
    pairs: [
      {
        id: 'p1',
        pickup: placeAt({ lat: -22.91, lng: -43.11 }),
        dropoff: placeAt({ lat: -22.92, lng: -43.12 }),
      },
    ],
  });

  it('names what is missing', () => {
    expect(toPlanRequest(emptyDraft(), now)).toEqual({ error: 'planner.needStart' });
    expect(toPlanRequest({ ...ready(), pairs: [] }, now)).toEqual({ error: 'planner.needStops' });
    expect(toPlanRequest({ ...ready(), endMode: 'end' }, now)).toEqual({
      error: 'planner.needEnd',
    });
  });

  it('sends time windows only in advanced mode', () => {
    const draft = ready();
    draft.pairs[0]!.dropoff.dueBy = '09:15';
    const simple = toPlanRequest(draft, now) as {
      body: { items: { dropoff: Record<string, unknown> }[] };
    };
    expect(simple.body.items[0]!.dropoff.dueBy).toBeUndefined();
    const advanced = toPlanRequest({ ...draft, windows: true }, now) as typeof simple;
    expect(advanced.body.items[0]!.dropoff).toMatchObject({
      dueBy: parseClock('09:15', now),
      serviceMinutes: 3,
    });
    draft.pairs[0]!.dropoff.dueBy = '9h';
    expect(toPlanRequest({ ...draft, windows: true }, now)).toEqual({ error: 'new.invalidTime' });
  });

  it('turns open orders into pairs and collected parcels into single deliveries', () => {
    const draft = draftFromOrders([order('a', 'picked_up', 1), order('b', 'pending', 2)], null);
    expect(draft.singles).toHaveLength(1);
    expect(draft.pairs.map((p) => p.orderId)).toEqual(['b']);
    expect(draft.start.lat).toBe(1);
  });
});

describe('import file detection', () => {
  it('trusts the extension, then the first character', () => {
    expect(detectFormat('orders.json', 'a,b')).toBe('json');
    expect(detectFormat('pasted', ' [{"customer":"x"}]')).toBe('json');
    expect(detectFormat('pasted', 'customer,address')).toBe('csv');
  });
});
