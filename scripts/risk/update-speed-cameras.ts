/*
 * Rebuilds src/risk/seed/rio-speed-cameras.json from OpenStreetMap through Overpass.
 *   npx tsx scripts/risk/update-speed-cameras.ts [overpass-url]
 * Run by hand; the application never calls Overpass. Data © OpenStreetMap contributors (ODbL).
 */
import { writeFileSync } from 'node:fs';
import type { SpeedCamera } from '../../src/risk/speed-cameras';

const DEFAULT_URL = 'https://overpass-api.de/api/interpreter';
const OUTPUT = 'src/risk/seed/rio-speed-cameras.json';
/** South, west, north, east of the city of Rio de Janeiro. */
const BBOX = '-23.10,-43.80,-22.74,-43.09';
const ATTEMPTS = 4;
const QUERY = `[out:json][timeout:90];
(node["highway"="speed_camera"](${BBOX});
 relation["type"="enforcement"]["enforcement"="maxspeed"](${BBOX}););
out body; node(r:"device"); out body;`;

interface Element {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
  members?: { type: string; ref: number; role: string }[];
}

/** Cameras are tagged nodes, or the device of a maxspeed enforcement relation. */
export function parseCameras(elements: Element[]): SpeedCamera[] {
  const limits = new Map<number, number>();
  const devices = new Set<number>();
  for (const relation of elements.filter((e) => e.type === 'relation'))
    for (const member of relation.members ?? [])
      if (member.role === 'device') {
        devices.add(member.ref);
        limits.set(member.ref, Number(relation.tags?.maxspeed));
      }
  const found = new Map<number, SpeedCamera>();
  for (const node of elements) {
    if (node.type !== 'node' || node.lat === undefined || node.lon === undefined) continue;
    if (node.tags?.highway !== 'speed_camera' && !devices.has(node.id)) continue;
    const maxspeed = Number(node.tags?.maxspeed) || limits.get(node.id) || null;
    found.set(node.id, { id: `node/${node.id}`, lat: node.lat, lng: node.lon, maxspeed });
  }
  return [...found.values()].sort((a, b) => a.id.localeCompare(b.id));
}

async function download(url: string): Promise<Element[]> {
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'user-agent': 'speed-camera-seed/1.0' },
      body: new URLSearchParams({ data: QUERY }),
      signal: AbortSignal.timeout(120_000),
    });
    if (response.ok) return ((await response.json()) as { elements: Element[] }).elements;
    if (attempt === ATTEMPTS) throw new Error(`Overpass answered ${response.status}`);
    await new Promise((resolve) => setTimeout(resolve, attempt * 20_000));
  }
}

async function main(): Promise<void> {
  const cameras = parseCameras(await download(process.argv[2] ?? DEFAULT_URL));
  if (cameras.length === 0) throw new Error('Overpass returned no camera; file left unchanged');
  const file = {
    attribution: '© colaboradores do OpenStreetMap',
    license: 'ODbL 1.0',
    source: 'https://www.openstreetmap.org/copyright',
    collectedAt: new Date().toISOString().slice(0, 10),
    cameras,
  };
  writeFileSync(OUTPUT, `${JSON.stringify(file, null, 1)}\n`);
  process.stdout.write(`${cameras.length} cameras written to ${OUTPUT}\n`);
}

if (process.argv[1]?.endsWith('update-speed-cameras.ts')) await main();
