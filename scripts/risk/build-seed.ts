/*
 * Builds src/risk/seed/rio-baseline.json, the reduced cut of real public data shipped with the
 * product. Sources: Data.Rio favela limits, ISP-RJ monthly statistics and district limits.
 *
 *   npx tsx scripts/risk/build-seed.ts            downloads everything into a temporary directory
 *   npx tsx scripts/risk/build-seed.ts <dir>      reuses files already downloaded there
 *
 * Needs `unrar` on the PATH: the district limits are published as a RAR archive. The raw files
 * stay outside the repository; only the simplified result is versioned.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  bboxIntersects,
  bboxOfGeometry,
  representativePoint,
  perimeterM,
  pointInGeometry,
} from '../../src/risk/geo';
import {
  DATARIO_FAVELAS_URL,
  DEFAULT_BBOX,
  PAGE,
  favelaQuery,
  parseFavelas,
  simplifyGeometry,
  type Favela,
} from '../../src/risk/providers/data-rio';
import {
  ISP_CSV_URL,
  decodeLatin1,
  historicalScores,
  parseIspCsv,
  percentile,
  weightedIndex,
} from '../../src/risk/providers/isp-dados';
import { parseKml } from '../../src/risk/providers/kml';

const LIMITS_URL = 'https://www.ispdados.rj.gov.br/Arquivos/CISPkml.rar';
const RIO_CITY = '3304557';
const OUT = 'src/risk/seed/rio-baseline.json';
const DISTRICT_SIMPLIFY_M = 45;
/** Smaller outlines are dropped from the shipped cut (the live sync brings all of them). */
const MIN_FAVELA_PERIMETER_M = 600;

const dir = process.argv[2]
  ? resolve(process.argv[2])
  : mkdtempSync(join(tmpdir(), 'rotanow-risk-'));

async function download(url: string, name: string): Promise<string> {
  const file = join(dir, name);
  if (existsSync(file)) return file;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  return file;
}

async function favelas(): Promise<Favela[]> {
  const out: Favela[] = [];
  for (let offset = 0; offset < 10 * PAGE; offset += PAGE) {
    const file = await download(favelaQuery(DATARIO_FAVELAS_URL, offset), `favelas-${offset}.json`);
    const payload = JSON.parse(readFileSync(file, 'utf8')) as { features: unknown[] };
    out.push(...parseFavelas(payload));
    if (payload.features.length < PAGE) break;
  }
  return out;
}

async function districtLimits() {
  const archive = await download(LIMITS_URL, 'CISPkml.rar');
  const target = join(dir, 'limits');
  mkdirSync(target, { recursive: true });
  execFileSync('unrar', ['x', '-o+', '-inul', archive, `${target}/`]);
  return parseKml(readFileSync(join(target, 'cisp.kml'), 'utf8')).map((placemark) => ({
    cisp: Number(placemark.data.CISP),
    areaKm2: Number(placemark.data.areakm2),
    geometry: placemark.geometry,
  }));
}

const csv = await download(ISP_CSV_URL, 'BaseDPEvolucaoMensalCisp.csv');
const summary = parseIspCsv(decodeLatin1(readFileSync(csv)));
const limits = await districtLimits();
const areas = new Map(limits.map((d) => [d.cisp, d.areaKm2]));
const scores = historicalScores(summary, areas);
const p95 = percentile(
  limits.flatMap((d) => {
    const stats = summary.byCisp.get(d.cisp);
    return stats ? [weightedIndex(stats.counts, d.areaKm2)] : [];
  }),
  0.95,
);

const districts = limits
  .filter((d) => {
    const stats = summary.byCisp.get(d.cisp);
    return (
      stats?.municipality === RIO_CITY && bboxIntersects(bboxOfGeometry(d.geometry), DEFAULT_BBOX)
    );
  })
  .sort((a, b) => a.cisp - b.cisp)
  .map((d) => ({
    cisp: d.cisp,
    areaKm2: d.areaKm2,
    score: scores.get(d.cisp) ?? 0,
    counts: summary.byCisp.get(d.cisp)!.counts,
    geometry: simplifyGeometry(d.geometry, DISTRICT_SIMPLIFY_M),
  }));

const kept = (await favelas())
  .map((f) => ({
    ...f,
    geometry: f.geometry.filter((p) => perimeterM(p[0]!) >= MIN_FAVELA_PERIMETER_M),
  }))
  .filter((f) => f.geometry.length > 0)
  .sort((a, b) => a.code.localeCompare(b.code))
  .map((f) => {
    const at = representativePoint(f.geometry);
    const district = districts.find((d) => pointInGeometry(at, d.geometry));
    return {
      code: f.code,
      name: f.name,
      district: f.district,
      cisp: district?.cisp ?? null,
      geometry: f.geometry,
    };
  });

const result = {
  collectedAt: new Date().toISOString().slice(0, 10),
  sources: [
    {
      name: 'Data.Rio / Instituto Pereira Passos (PCRJ): favela limits (orthophotos of 2019)',
      url: DATARIO_FAVELAS_URL,
      license: 'City of Rio open data; attribution to Instituto Pereira Passos, PCRJ',
    },
    {
      name: 'ISP-RJ: monthly statistics by police district',
      url: ISP_CSV_URL,
      license: 'PDDL (public domain)',
      period: `${summary.from} to ${summary.to}`,
    },
    {
      name: 'ISP-RJ: police district limits (2019)',
      url: LIMITS_URL,
      license: 'PDDL (public domain)',
    },
  ],
  p95Index: Math.round(p95 * 1000) / 1000,
  periodFrom: summary.from,
  periodTo: summary.to,
  districts,
  favelas: kept,
};

writeFileSync(OUT, `${JSON.stringify(result)}\n`);
process.stdout.write(
  `${OUT}: ${districts.length} districts, ${kept.length} favelas, ISP ${summary.from}..${summary.to}\n`,
);
