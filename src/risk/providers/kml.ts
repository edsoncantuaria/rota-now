/* Just enough KML: placemarks with polygons and their simple data fields. */
import type { LngLat, MultiPolygon, Ring } from '../types';

export interface KmlPlacemark {
  name: string;
  data: Record<string, string>;
  geometry: MultiPolygon;
}

const decode = (value: string): string =>
  value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();

function ringFrom(text: string): Ring {
  const ring: Ring = [];
  for (const tuple of text.trim().split(/\s+/)) {
    const [lng, lat] = tuple.split(',').map(Number);
    if (lng !== undefined && lat !== undefined && Number.isFinite(lng) && Number.isFinite(lat))
      ring.push([lng, lat] as LngLat);
  }
  return ring;
}

const rings = (block: string, tag: string): Ring[] =>
  [...block.matchAll(new RegExp(`<${tag}>[\\s\\S]*?<coordinates>([\\s\\S]*?)</coordinates>`, 'g'))]
    .map((match) => ringFrom(match[1] ?? ''))
    .filter((ring) => ring.length >= 4);

export function parseKml(xml: string): KmlPlacemark[] {
  const placemarks: KmlPlacemark[] = [];
  for (const match of xml.matchAll(/<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/g)) {
    const body = match[1] ?? '';
    const geometry: MultiPolygon = [];
    for (const polygon of body.matchAll(/<Polygon\b[^>]*>([\s\S]*?)<\/Polygon>/g)) {
      const block = polygon[1] ?? '';
      const [outer] = rings(block, 'outerBoundaryIs');
      if (outer) geometry.push([outer, ...rings(block, 'innerBoundaryIs')]);
    }
    const data: Record<string, string> = {};
    for (const field of body.matchAll(/<SimpleData name="([^"]+)">([\s\S]*?)<\/SimpleData>/g))
      data[field[1] as string] = decode(field[2] ?? '');
    const name = decode(/<name>([\s\S]*?)<\/name>/.exec(body)?.[1] ?? '');
    if (geometry.length > 0) placemarks.push({ name, data, geometry });
  }
  return placemarks;
}
