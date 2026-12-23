import { describe, expect, it } from 'vitest';
import { inStateBox } from '../../src/domain/region';
import { baseline, baselineZones } from '../../src/risk/baseline';
import { pointInGeometry } from '../../src/risk/geo';
import { inArea, METRO_AREAS } from '../../src/risk/sources';
import { cameraBase } from '../../src/risk/speed-cameras';
import type { LngLat, MultiPolygon } from '../../src/risk/types';

const districtsAt = (point: LngLat) =>
  baseline.districts.filter((d) => pointInGeometry(point, d.geometry as MultiPolygon));

describe('statewide baseline', () => {
  it('holds every police district and all 92 municipalities', () => {
    expect(baseline.districts).toHaveLength(137);
    expect(new Set(baseline.districts.flatMap((d) => d.covers)).size).toBe(92);
  });

  it('records the municipality of each district instead of the capital', () => {
    const zones = baselineZones({}).filter((z) => z.kind === 'cisp');
    const campos = zones.find((z) => z.ibgeMunicipio === '3301009');
    expect(campos?.name).toContain('Campos dos Goytacazes');
    expect(new Set(zones.map((z) => z.ibgeMunicipio)).size).toBeGreaterThan(70);
  });

  it.each([
    ['Queimados', -43.5553, -22.7161],
    ['Nova Iguaçu', -43.4603, -22.7556],
    ['Niterói', -43.1034, -22.8832],
    ['São Gonçalo', -43.0539, -22.8268],
    ['Petrópolis', -43.1786, -22.505],
    ['Campos dos Goytacazes', -41.3244, -21.7545],
    ['Volta Redonda', -44.1042, -22.5231],
    ['Paraty', -44.7131, -23.2178],
  ])('has statistics for %s', (name, lng, lat) => {
    expect(
      districtsAt([lng, lat])
        .map((d) => d.municipalityName)
        .join(),
    ).toContain(name);
  });

  it('has none for São Paulo', () => {
    expect(districtsAt([-46.6333, -23.5505])).toHaveLength(0);
  });
});

describe('metro area read live', () => {
  const rio = METRO_AREAS.RJ!;
  it.each([
    ['Maricá', -42.8186, -22.9194],
    ['Itaboraí', -42.859, -22.7447],
    ['Rio Bonito', -42.6097, -22.7086],
    ['Cachoeiras de Macacu', -42.6533, -22.4625],
    ['Paracambi', -43.7108, -22.6089],
    ['Queimados', -43.5553, -22.7161],
    ['Copacabana', -43.1822, -22.9711],
  ])('includes %s', (_name, lng, lat) => expect(inArea([lng, lat], rio)).toBe(true));

  it.each([
    ['Petrópolis', -43.1786, -22.505],
    ['Teresópolis', -42.9659, -22.4123],
    ['Campos dos Goytacazes', -41.3244, -21.7545],
    ['Volta Redonda', -44.1042, -22.5231],
    ['Cabo Frio', -42.0186, -22.8894],
  ])('leaves %s out', (_name, lng, lat) => expect(inArea([lng, lat], rio)).toBe(false));
});

describe('speed cameras', () => {
  it('cover the state, not only the capital', () => {
    const outside = cameraBase.cameras.filter(
      (c) => c.lng < -43.8 || c.lng > -43.09 || c.lat > -22.74 || c.lat < -23.1,
    );
    expect(outside.length).toBeGreaterThan(100);
    expect(cameraBase.cameras.every(inStateBox)).toBe(true);
    expect(cameraBase.attribution).toContain('OpenStreetMap');
  });
});
