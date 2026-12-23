/*
 * Builds the cuts of real public data shipped with the product, for the whole state of Rio:
 *   src/risk/seed/rio-baseline.json  ISP-RJ statistics and limits of every police district (CISP)
 *                                    plus the favela limits of the capital (Data.Rio)
 *   src/risk/seed/rj-metro.json      outlines of the metro area read live by Fogo Cruzado
 *   web/src/map/rj-state.json and apps/courier/assets/geo/rj-state.json  state outline for the maps
 * Municipality names and outlines come from the IBGE localities and meshes APIs.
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
import { perimeterM, pointInGeometry, representativePoint } from '../../src/risk/geo';
import {
  DATARIO_FAVELAS_URL,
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
import { toMultiPolygon } from '../../src/risk/providers/geojson';
import { parseKml } from '../../src/risk/providers/kml';
import type { MultiPolygon } from '../../src/risk/types';

const LIMITS_URL = 'https://www.ispdados.rj.gov.br/Arquivos/CISPkml.rar';
const IBGE = 'https://servicodados.ibge.gov.br/api';
const STATE_MESH_URL = `${IBGE}/v3/malhas/estados/33?formato=application/vnd.geo%2Bjson&qualidade=intermediaria`;
const MUNICIPAL_MESH_URL = `${STATE_MESH_URL}&intrarregiao=municipio`;
const NAMES_URL = `${IBGE}/v1/localidades/estados/33/municipios`;
const OUT = 'src/risk/seed/rio-baseline.json';
const METRO_OUT = 'src/risk/seed/rj-metro.json';
const OUTLINE_OUT = ['web/src/map/rj-state.json', 'apps/courier/assets/geo/rj-state.json'];
const RIO_CITY = '3304557';
/** The capital keeps the finer outline; elsewhere the districts are far larger. */
const CITY_SIMPLIFY_M = 45;
const STATE_SIMPLIFY_M = 100;
/** Islets smaller than this are dropped; the largest part of a district always stays. */
const MIN_ISLET_PERIMETER_M = 1500;
/*
 * The municipalities of the Rio metro area that Fogo Cruzado reports on: the capital, the Baixada
 * Fluminense and the eastern side. IBGE also lists Petrópolis in the metro region; the source
 * does not, so it is left out rather than claimed as watched.
 */
const LIVE_METRO = [
  'Rio de Janeiro',
  'Belford Roxo',
  'Duque de Caxias',
  'Guapimirim',
  'Itaguaí',
  'Japeri',
  'Magé',
  'Mesquita',
  'Nilópolis',
  'Nova Iguaçu',
  'Paracambi',
  'Queimados',
  'São João de Meriti',
  'Seropédica',
  'Niterói',
  'São Gonçalo',
  'Itaboraí',
  'Maricá',
  'Rio Bonito',
  'Cachoeiras de Macacu',
  'Tanguá',
];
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

const json = async <T>(url: string, name: string): Promise<T> =>
  JSON.parse(readFileSync(await download(url, name), 'utf8')) as T;

interface Mesh {
  features: { properties: { codarea: string }; geometry: unknown }[];
}

const outlines = (mesh: Mesh) =>
  mesh.features.map((f) => ({
    code: f.properties.codarea,
    geometry: toMultiPolygon(f.geometry) as MultiPolygon,
  }));

const names = new Map(
  (await json<{ id: number; nome: string }[]>(NAMES_URL, 'ibge-names.json')).map((m) => [
    String(m.id),
    m.nome,
  ]),
);
const municipalities = outlines(await json<Mesh>(MUNICIPAL_MESH_URL, 'ibge-municipalities.json'));
const state = outlines(await json<Mesh>(STATE_MESH_URL, 'ibge-state.json'));

function trimmed(geometry: MultiPolygon, toleranceM: number): MultiPolygon {
  const sizes = geometry.map((polygon) => perimeterM(polygon[0]!));
  const largest = Math.max(...sizes);
  return simplifyGeometry(
    geometry.filter((_, i) => sizes[i]! >= MIN_ISLET_PERIMETER_M || sizes[i] === largest),
    toleranceM,
  );
}

/* The ISP file drops some accents ("Barra do Pirai"), so names are compared without them. */
const fold = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toUpperCase();
const codes = new Map([...names].map(([code, name]) => [fold(name), code]));
/** Spellings of the ISP file that differ from the IBGE ones. */
const ISP_SPELLINGS: Record<string, string> = {
  'Paty dos Alferes': 'Paty do Alferes',
  'Bom Jesus de Itabapoana': 'Bom Jesus do Itabapoana',
  'Trajano de Morais': 'Trajano de Moraes',
};
const codeOf = (name: string): string => {
  const code = codes.get(fold(ISP_SPELLINGS[name] ?? name));
  if (!code) throw new Error(`municipality unknown to IBGE: ${name}`);
  return code;
};
const districts = limits
  .filter((d) => summary.byCisp.has(d.cisp))
  .sort((a, b) => a.cisp - b.cisp)
  .map((d) => {
    const stats = summary.byCisp.get(d.cisp)!;
    const covers = stats.municipalityNames.map(codeOf);
    /* The first one listed, when the district serves several. */
    const municipality = covers[0]!;
    return {
      cisp: d.cisp,
      municipality,
      municipalityName: covers.map((code) => names.get(code)!).join(', '),
      covers,
      areaKm2: d.areaKm2,
      score: scores.get(d.cisp) ?? 0,
      counts: stats.counts,
      geometry: trimmed(d.geometry, municipality === RIO_CITY ? CITY_SIMPLIFY_M : STATE_SIMPLIFY_M),
    };
  });

const covered = new Set(districts.flatMap((d) => d.covers));
const uncovered = [...names].filter(([code]) => !covered.has(code));
if (uncovered.length > 0)
  throw new Error(`municipalities without a district: ${uncovered.map(([, n]) => n).join(', ')}`);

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
    {
      name: 'IBGE: municipality names and state and municipal meshes',
      url: `${IBGE}/docs/malhas`,
      license: 'Public data; attribution to IBGE',
    },
  ],
  p95Index: Math.round(p95 * 1000) / 1000,
  periodFrom: summary.from,
  periodTo: summary.to,
  districts,
  favelas: kept,
};

const metro = LIVE_METRO.flatMap((name) => {
  const code = [...names].find(([, n]) => n === name)?.[0];
  const found = municipalities.find((m) => m.code === code);
  if (!found) throw new Error(`no outline for ${name}`);
  return trimmed(found.geometry, STATE_SIMPLIFY_M);
});

const outline = {
  type: 'Feature',
  properties: { source: 'IBGE, API de malhas geográficas', uf: 'RJ' },
  geometry: { type: 'MultiPolygon', coordinates: trimmed(state[0]!.geometry, STATE_SIMPLIFY_M) },
};

writeFileSync(OUT, `${JSON.stringify(result)}\n`);
writeFileSync(METRO_OUT, `${JSON.stringify(metro)}\n`);
for (const file of OUTLINE_OUT) writeFileSync(file, `${JSON.stringify(outline)}\n`);
process.stdout.write(
  `${OUT}: ${districts.length} districts, ${covered.size} municipalities, ${kept.length} favelas, ISP ${summary.from}..${summary.to}\n`,
);
