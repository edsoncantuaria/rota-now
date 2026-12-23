/* Spreadsheet headers and values accepted by the order import, in English, Portuguese and
 * Spanish, whatever the interface language is. */
import { REGIONS, REGION_IDS, type RegionId } from './city';

export type ImportColumn =
  | 'customer'
  | 'customerPhone'
  | 'address'
  | 'region'
  | 'district'
  | 'cep'
  | 'houseNumber'
  | 'complement'
  | 'reference'
  | 'city'
  | 'uf'
  | 'storeId'
  | 'pickup'
  | 'note'
  | 'lat'
  | 'lng'
  | 'dueAt'
  | 'deadline'
  | 'weight'
  | 'volume'
  | 'priority';

/** Accent, case and punctuation insensitive form of a header or name. */
export const canonicalKey = (key: string): string =>
  key
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const ALIASES: Record<ImportColumn, string> = {
  customer:
    'customer customername name client clientname cliente nome nomecliente nomedocliente nombre nombrecliente nombredelcliente destinatario recipient',
  customerPhone:
    'customerphone phone phonenumber telephone mobile telefone tel fone celular whatsapp telefono movil',
  address:
    'address deliveryaddress endereco enderecoentrega enderecodeentrega logradouro direccion direccionentrega direcciondeentrega entrega destino dropoff delivery destination',
  region: 'region regiao zona',
  /** A neighbourhood fills the address and still names the region when it matches one. */
  district: 'bairro barrio neighborhood neighbourhood district',
  cep: 'cep zip zipcode postalcode postcode codigopostal',
  houseNumber: 'numero number housenumber',
  complement: 'complemento complement',
  reference: 'referencia reference pontodereferencia referencepoint puntodereferencia',
  city: 'cidade city ciudad',
  uf: 'uf state estado',
  storeId: 'storeid',
  pickup:
    'store storename pickup pickupaddress coleta enderecocoleta enderecodecoleta origem loja deposito depot warehouse recogida direccionrecogida origen tienda origin',
  note: 'note notes nota notas observacao observacoes obs observacion observaciones comentario comment instructions',
  lat: 'destlat lat latitude latitud',
  lng: 'destlng lng lon long longitude longitud',
  dueAt: 'dueat',
  deadline:
    'deadline due duedate date deliverydate data dataentrega datadeentrega fechadeentrega prazo entregarate fecha fechaentrega plazo limite',
  weight: 'weight weightkg peso pesokg',
  volume: 'volume volumem3 m3 cubagem volumen volumenm3',
  priority: 'priority prioridade prioridad',
};

const BY_ALIAS = new Map<string, ImportColumn>(
  (Object.entries(ALIASES) as [ImportColumn, string][]).flatMap(([column, names]) =>
    names.split(' ').map((name) => [name, column] as const),
  ),
);

export const columnOf = (header: string): ImportColumn | undefined =>
  BY_ALIAS.get(canonicalKey(header));

/** "-22,905", "1.234,5" and "-22.905" all read as numbers; anything else is null. */
export function parseDecimal(value: string): number | null {
  const text = value.trim();
  const plain = text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text;
  return /^[+-]?\d+(\.\d+)?$/.test(plain) ? Number(plain) : null;
}

const DMY = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T](\d{1,2}):(\d{2}))?$/;
const YMD = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?$/;

/** DD/MM/YYYY or YYYY-MM-DD, optional HH:MM, in São Paulo time; a date alone means 23:59. */
export function parseDeadline(value: string): number | null {
  const text = value.trim();
  const dmy = DMY.exec(text);
  const ymd = YMD.exec(text);
  if (!dmy && !ymd) return null;
  const match = (dmy ?? ymd) as RegExpExecArray;
  const year = Number(dmy ? match[3] : match[1]);
  const month = Number(match[2]);
  const day = Number(dmy ? match[1] : match[3]);
  const hour = match[4] === undefined ? 23 : Number(match[4]);
  const minute = match[5] === undefined ? 59 : Number(match[5]);
  const at = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(at);
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day || hour > 23 || minute > 59)
    return null;
  return at + 3 * 3_600_000;
}

/** Region by id or by name; null when the text names no region. */
export function regionOf(value: string): RegionId | null {
  const key = canonicalKey(value);
  return REGION_IDS.find((id) => id === key || canonicalKey(REGIONS[id].name) === key) ?? null;
}
