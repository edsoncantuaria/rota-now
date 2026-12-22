import { describe, expect, it } from 'vitest';
import { isPhone, maskPhone, telHref } from '../../web/src/lib/phone';
import { detectFormat, decodeFile } from '../../web/src/lib/import';
import { FLEET, VEHICLE_PATHS } from '../../web/src/lib/vehicles';

describe('phone mask', () => {
  it('formats mobile and landline numbers as they are typed', () => {
    expect(maskPhone('21999998888')).toBe('(21) 99999-8888');
    expect(maskPhone('2133334444')).toBe('(21) 3333-4444');
    expect(maskPhone('219')).toBe('(21) 9');
    expect(maskPhone('(21')).toBe('(21');
    expect(maskPhone('5521999998888')).toBe('(21) 99999-8888');
    expect(maskPhone('')).toBe('');
  });

  it('keeps a country code after "+"', () => {
    expect(maskPhone('+351 912 345 678')).toBe('+351 912 345 678');
    expect(maskPhone('+5521999998888')).toBe('+55 (21) 99999-8888');
  });

  it('validates and links both forms', () => {
    expect(isPhone('(21) 99999-8888')).toBe(true);
    expect(isPhone('+351 912 345 678')).toBe(true);
    expect(isPhone('999')).toBe(false);
    expect(telHref('21999998888')).toBe('tel:+5521999998888');
    expect(telHref('+351912345678')).toBe('tel:+351912345678');
  });
});

describe('web helpers', () => {
  it('reads spreadsheets saved in the Windows code page', () => {
    const latin1 = new Uint8Array([0x6e, 0x6f, 0x6d, 0x65, 0x3b, 0xe7]);
    expect(decodeFile(latin1.buffer)).toBe('nome;ç');
    expect(detectFormat('a.csv', '')).toBe('csv');
  });

  it('has an icon for every vehicle of the fleet', () => {
    for (const vehicle of FLEET) expect(VEHICLE_PATHS[vehicle]).toMatch(/^M/);
  });
});
