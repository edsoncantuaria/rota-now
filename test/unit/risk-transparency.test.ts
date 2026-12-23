import { describe, expect, it } from 'vitest';
import { parseCameras } from '../../scripts/risk/update-speed-cameras';
import { parseMentions, RECENT_MS } from '../../src/risk/buzz/parse';
import { areaName, placeOf } from '../../src/risk/buzz/place';
import { coverageOf } from '../../src/risk/coverage';
import { cameraBase, camerasNear, type CameraBase } from '../../src/risk/speed-cameras';
import type { LngLat, ScoredZone } from '../../src/risk/types';
import { mentionsAnswer } from '../helpers/risk-doubles';

const district: ScoredZone = {
  id: 'd',
  name: 'CISP',
  source: 'isp',
  kind: 'cisp',
  score: 0,
  band: 'free',
  multiplier: 1,
  blocked: false,
  demo: false,
  components: { structural: 0, historical: 0, dynamic: 0 },
  geometry: [
    [
      [
        [-43.3, -23],
        [-43.1, -23],
        [-43.1, -22.8],
        [-43.3, -22.8],
        [-43.3, -23],
      ],
    ],
  ],
};
const inRio: LngLat[] = [
  [-43.2, -22.9],
  [-43.18, -22.9],
];
const inSaoPaulo: LngLat[] = [
  [-46.63, -23.55],
  [-46.65, -23.56],
];
const coverage = (stops: LngLat[], live = [] as Parameters<typeof coverageOf>[0]['live']) =>
  coverageOf({ stops, paths: [stops], zones: [district], live });

describe('coverage', () => {
  it('is full only with public statistics under the whole route', () => {
    expect(coverage(inRio)).toBe('full');
    expect(coverage(inSaoPaulo)).toBe('none');
    expect(coverage([inRio[0]!, [-43.0, -22.9]])).toBe('partial');
  });

  it('treats live reports alone as partial', () => {
    const recife: LngLat[] = [
      [-34.9, -8.05],
      [-34.89, -8.06],
    ];
    expect(coverage(recife)).toBe('none');
    expect(coverage(recife, [{ minLng: -35.2, minLat: -8.6, maxLng: -34.8, maxLat: -7.7 }])).toBe(
      'partial',
    );
  });
});

describe('speed cameras', () => {
  const base: CameraBase = {
    attribution: 'fixture',
    collectedAt: '2026-01-01',
    cameras: [
      { id: 'near', lat: -22.9001, lng: -43.19, maxspeed: 60 },
      { id: 'far', lat: -22.91, lng: -43.19, maxspeed: null },
    ],
  };

  it('keeps only the cameras beside each route', () => {
    const detour: LngLat[] = [inRio[0]!, [-43.19, -22.892], inRio[1]!];
    expect(camerasNear(detour, inRio, base).items).toEqual([{ ...base.cameras[0], on: ['fast'] }]);
  });

  it('ships a dated OpenStreetMap base with attribution', () => {
    expect(cameraBase.attribution).toContain('OpenStreetMap');
    expect(cameraBase.cameras.length === 0).toBe(cameraBase.collectedAt === null);
  });

  it('reads tagged nodes and the devices of enforcement relations', () => {
    const found = parseCameras([
      {
        type: 'relation',
        id: 9,
        tags: { maxspeed: '50' },
        members: [{ type: 'node', ref: 2, role: 'device' }],
      },
      { type: 'node', id: 1, lat: -22.9, lon: -43.2, tags: { highway: 'speed_camera' } },
      { type: 'node', id: 2, lat: -22.91, lon: -43.21 },
      { type: 'node', id: 3, lat: -22.92, lon: -43.22 },
    ]);
    expect(found.map((c) => [c.id, c.maxspeed])).toEqual([
      ['node/1', null],
      ['node/2', 50],
    ]);
  });
});

describe('web mentions', () => {
  const NOW = Date.parse('2026-12-23T15:00:00Z');

  it('keeps only a cited link with source and a recent date and time', () => {
    expect(parseMentions(mentionsAnswer(NOW), NOW)).toEqual([
      expect.objectContaining({ source: 'Fonte de teste', category: 'blockade' }),
    ]);
    expect(parseMentions(mentionsAnswer(NOW), NOW + RECENT_MS)).toEqual([]);
  });

  it('drops an item without date, without time or without source', () => {
    const url = 'https://noticias.example.com/a';
    const item = { summary: 's', category: 'traffic', source: 'f', url };
    const answer = (extra: object) => ({
      choices: [
        {
          message: {
            content: `\`\`\`json\n${JSON.stringify({ items: [{ ...item, ...extra }] })}\n\`\`\``,
            annotations: [{ type: 'url_citation', url_citation: { url } }],
          },
        },
      ],
    });
    expect(parseMentions(answer({}), NOW)).toEqual([]);
    expect(parseMentions(answer({ published_at: '2026-12-23' }), NOW)).toEqual([]);
    expect(parseMentions(answer({ published_at: '2026-12-23T11:00', source: '' }), NOW)).toEqual(
      [],
    );
    expect(parseMentions(answer({ published_at: '2026-12-23T11:00' }), NOW)).toHaveLength(1);
  });

  it('sends the area name, never the street or the number', () => {
    expect(areaName('Rua do Catete, 310, Catete')).toBe('Catete');
    expect(areaName('CD Centro')).toBe('');
    expect(areaName('Av. Rio Branco, 156, Centro, Rio de Janeiro - RJ, 20040-006')).toBe(
      'Centro, Rio de Janeiro',
    );
    expect(placeOf(-22.9312, -43.1779, 'CD').key).toBe('cell:-22.94,-43.18');
  });
});
