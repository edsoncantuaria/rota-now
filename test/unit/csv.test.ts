import { describe, expect, it } from 'vitest';
import { detectDelimiter, parseCsv } from '../../src/domain/csv';
import { columnOf, parseDeadline, parseDecimal, regionOf } from '../../src/domain/import-columns';

describe('spreadsheet parsing', () => {
  it('reads comma, semicolon and tab files with BOM, sep line and quotes', () => {
    expect(parseCsv('\uFEFFname;address\n"Ana; Prado";R. A, 10\n')).toEqual([
      ['name', 'address'],
      ['Ana; Prado', 'R. A, 10'],
    ]);
    expect(parseCsv('sep=,\r\na,b\r\n1,"say ""hi"""\r\n')).toEqual([
      ['a', 'b'],
      ['1', 'say "hi"'],
    ]);
    expect(detectDelimiter('nombre\tteléfono\tdirección')).toBe('\t');
  });

  it('recognises headers in English, Portuguese and Spanish', () => {
    const cases = {
      customer: ['Name', 'CUSTOMER', 'Nome', 'Cliente', 'Nombre'],
      customerPhone: ['Phone', 'Telefone', 'Fone', 'Tel.', 'Teléfono'],
      address: ['Address', 'Endereço', 'ENDERECO', 'Dirección', 'Entrega', 'Destino', 'Dropoff'],
      pickup: ['Pickup', 'Coleta', 'Origem', 'Recogida'],
      note: ['Notes', 'Observação', 'Obs', 'Notas'],
      weight: ['Weight', 'Peso'],
      priority: ['Priority', 'Prioridade', 'Prioridad'],
      deadline: ['Deadline', 'Prazo', 'Data de entrega', 'Fecha'],
    } as const;
    for (const [column, headers] of Object.entries(cases))
      for (const header of headers) expect([header, columnOf(header)]).toEqual([header, column]);
  });

  it('accepts decimal commas, both date formats and region names', () => {
    expect(parseDecimal('-22,9052')).toBe(-22.9052);
    expect(parseDecimal('1.234,5')).toBe(1234.5);
    expect(parseDecimal('-43.18')).toBe(-43.18);
    expect(parseDecimal('abc')).toBeNull();
    const expected = Date.parse('2026-12-31T18:30:00-03:00');
    expect(parseDeadline('31/12/2026 18:30')).toBe(expected);
    expect(parseDeadline('2026-12-31 18:30')).toBe(expected);
    expect(parseDeadline('31/02/2026')).toBeNull();
    expect(regionOf('Centro')).toBe('centro');
  });
});
