import type { Locale } from '../i18n';

/* Spreadsheet templates offered in the import dialog. The server reads headers in the three
 * languages whatever the interface shows; the region comes from the located address. */
export const CSV_TEMPLATES: Record<Locale, string> = {
  en:
    'customer,phone,address,pickup,note\n' +
    '"Helena Moura","(21) 98888-7777","R. do Ouvidor, 120, Centro, Rio de Janeiro",,"Leave at the front desk"\n',
  'pt-BR':
    'nome;telefone;endereço;coleta;observação\n' +
    '"Helena Moura";"(21) 98888-7777";"R. do Ouvidor, 120, Centro, Rio de Janeiro";;"Deixar na portaria"\n',
  es:
    'nombre;teléfono;dirección;recogida;notas\n' +
    '"Helena Moura";"(21) 98888-7777";"R. do Ouvidor, 120, Centro, Rio de Janeiro";;"Dejar en recepción"\n',
};

/** UTF-8, falling back to the Windows code page spreadsheets still export in. */
export function decodeFile(data: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('windows-1252').decode(data);
  }
}

export function detectFormat(name: string, text: string): 'csv' | 'json' {
  if (name.toLowerCase().endsWith('.json')) return 'json';
  if (name.toLowerCase().endsWith('.csv')) return 'csv';
  return /^\s*[[{]/.test(text) ? 'json' : 'csv';
}
