/*
 * ISP-RJ open data (PDDL): monthly counts per police district (CISP) since 2003, ';' separated,
 * latin-1. There is no hour of day in the series.
 */
import { pointInGeometry } from '../geo';
import { timedFetch } from '../http';
import { clamp01, round3 } from '../score';
import type { LngLat, ZoneRecord } from '../types';
import type { RiskDataProvider, ZoneUpsert } from './provider';

export const ISP_CSV_URL = 'https://www.ispdados.rj.gov.br/Arquivos/BaseDPEvolucaoMensalCisp.csv';

export interface CispCounts {
  roubo_carga: number;
  roubo_veiculo: number;
  roubo_transeunte: number;
  hom_doloso: number;
}

export interface CispStats {
  cisp: number;
  /** IBGE code; 9999999 when the district serves more than one municipality. */
  municipality: string;
  /** Names of the municipalities the district serves. */
  municipalityNames: string[];
  counts: CispCounts;
}

export interface IspSummary {
  /** First and last month of the 12-month window, AAAA-MM. */
  from: string;
  to: string;
  byCisp: Map<number, CispStats>;
}

const WEIGHTS: CispCounts = {
  roubo_carga: 3,
  roubo_veiculo: 2,
  roubo_transeunte: 1,
  hom_doloso: 1,
};
const COLUMNS = Object.keys(WEIGHTS) as (keyof CispCounts)[];

/** The file is latin-1; decoding by hand does not depend on the runtime's TextDecoder labels. */
export function decodeLatin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192)
    out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return out;
}

/** Splits on ';' outside quotes: districts of several municipalities list them in one cell. */
const cells = (line: string): string[] =>
  Array.from(line.matchAll(/(?:^|;)(?:"([^"]*)"|([^;]*))/g), (m) => m[1] ?? m[2] ?? '');

/** Sums the last `months` months present in the file, per CISP. */
export function parseIspCsv(text: string, months = 12): IspSummary {
  const lines = text.split(/\r?\n/).filter(Boolean);
  const header = cells(lines[0] ?? '');
  const column = (name: string): number => {
    const index = header.indexOf(name);
    if (index < 0) throw new Error(`ISP file without column ${name}`);
    return index;
  };
  const at = {
    cisp: column('cisp'),
    mes: column('mes'),
    ano: column('ano'),
    mcirc: column('mcirc'),
    // Only the seed builder needs the names; the weekly refresh works without them.
    munic: header.indexOf('munic'),
    counts: COLUMNS.map((name) => [name, column(name)] as const),
  };
  const rows = lines.slice(1).map(cells);
  const month = (row: string[]) => Number(row[at.ano]) * 12 + Number(row[at.mes]) - 1;
  const last = rows.reduce((max, row) => Math.max(max, month(row) || 0), 0);
  const first = last - months + 1;
  const byCisp = new Map<number, CispStats>();
  for (const row of rows) {
    const m = month(row);
    if (!(m >= first && m <= last)) continue;
    const cisp = Number(row[at.cisp]);
    const stats = byCisp.get(cisp) ?? {
      cisp,
      municipality: row[at.mcirc] ?? '',
      municipalityNames: (row[at.munic] ?? '').split(';').filter(Boolean),
      counts: { roubo_carga: 0, roubo_veiculo: 0, roubo_transeunte: 0, hom_doloso: 0 },
    };
    for (const [name, index] of at.counts) stats.counts[name] += Number(row[index]) || 0;
    byCisp.set(cisp, stats);
  }
  const label = (m: number) => `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`;
  return { from: label(first), to: label(last), byCisp };
}

export const weightedIndex = (counts: CispCounts, areaKm2: number): number =>
  areaKm2 > 0 ? COLUMNS.reduce((sum, c) => sum + WEIGHTS[c] * counts[c], 0) / areaKm2 : 0;

export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] as number;
}

/** Index per km², normalized so the 95th percentile of the districts is 1.0. */
export function historicalScores(
  summary: IspSummary,
  areas: ReadonlyMap<number, number>,
): Map<number, number> {
  const index = new Map<number, number>();
  for (const [cisp, area] of areas) {
    const stats = summary.byCisp.get(cisp);
    if (stats) index.set(cisp, weightedIndex(stats.counts, area));
  }
  const p95 = percentile([...index.values()], 0.95);
  return new Map([...index].map(([cisp, v]) => [cisp, p95 > 0 ? round3(clamp01(v / p95)) : 0]));
}

/** The district that contains a point, for zones that inherit its history. */
export function cispAt(point: LngLat, zones: readonly ZoneRecord[]): ZoneRecord | undefined {
  return zones.find((z) => z.kind === 'cisp' && pointInGeometry(point, z.geometry));
}

/**
 * Refreshes district statistics over the geometry already stored. The district limits are only
 * published as a RAR archive, so geometry changes go through scripts/risk/build-seed.ts.
 */
export const ispDados: RiskDataProvider = {
  id: 'isp',
  uf: ['RJ'],
  intervalMs: 7 * 86_400_000,
  status: () => ({ enabled: true }),
  async fetchZones(ctx) {
    const stored = await ctx.zones();
    const districts = stored.filter((z) => z.kind === 'cisp');
    if (districts.length === 0) return [];
    const response = await timedFetch(ctx, 'ISP', ctx.env.ISP_CSV_URL || ISP_CSV_URL);
    if (!response.ok) throw new Error(`ISP answered ${response.status}`);
    const summary = parseIspCsv(decodeLatin1(new Uint8Array(await response.arrayBuffer())));
    // Districts outside the stored cut keep the statewide percentile recorded with each zone.
    const p95 = Number(districts[0]?.properties?.p95Index ?? 0);
    const scores = new Map<number, number>();
    const updates: ZoneUpsert[] = [];
    for (const zone of districts) {
      const cisp = Number(zone.externalRef);
      const stats = summary.byCisp.get(cisp);
      const area = Number(zone.properties?.areaKm2 ?? 0);
      if (!stats || !(p95 > 0)) continue;
      const index = weightedIndex(stats.counts, area);
      scores.set(cisp, round3(clamp01(index / p95)));
      updates.push({
        ...zone,
        historical: scores.get(cisp) as number,
        properties: {
          ...zone.properties,
          counts: stats.counts,
          periodFrom: summary.from,
          periodTo: summary.to,
        },
      });
    }
    for (const zone of stored) {
      const score = scores.get(Number(zone.properties?.cisp));
      if (zone.kind === 'favela' && score !== undefined)
        updates.push({ ...zone, historical: score });
    }
    return updates;
  },
};
