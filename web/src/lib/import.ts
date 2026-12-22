/** Spreadsheet template offered in the import dialog; columns match POST /api/orders/import. */
export const CSV_TEMPLATE =
  'customer,customerPhone,address,region,store,note,lat,lng\n' +
  '"Helena Moura",21988887777,"R. do Ouvidor, 120, Centro",centro,"Padaria Vila Nova","Leave at the front desk",-22.9050,-43.1755\n';

export function detectFormat(name: string, text: string): 'csv' | 'json' {
  if (name.toLowerCase().endsWith('.json')) return 'json';
  if (name.toLowerCase().endsWith('.csv')) return 'csv';
  return /^\s*[[{]/.test(text) ? 'json' : 'csv';
}
