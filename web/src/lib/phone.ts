/* One phone format for every input and every display: (21) 99999-9999 or (21) 3333-4444.
 * A leading "+" keeps the country code; +55 gets the Brazilian mask after it. */

function local(digits: string): string {
  const d = digits.slice(0, 11);
  if (!d) return '';
  if (d.length <= 2) return `(${d}`;
  const area = `(${d.slice(0, 2)}) `;
  const rest = d.slice(2);
  if (rest.length <= 4) return area + rest;
  const split = rest.length > 8 ? 5 : 4;
  return `${area}${rest.slice(0, split)}-${rest.slice(split)}`;
}

export function maskPhone(value: string): string {
  const raw = value.trimStart();
  if (raw.startsWith('+')) {
    const digits = raw.replace(/\D/g, '');
    if (digits.startsWith('55') && digits.length > 2) return `+55 ${local(digits.slice(2))}`;
    return `+${raw
      .slice(1)
      .replace(/[^\d ]/g, '')
      .replace(/ {2,}/g, ' ')
      .slice(0, 19)}`;
  }
  const digits = raw.replace(/\D/g, '');
  // A pasted number that carries the Brazilian country code without the "+".
  return local(digits.length > 11 && digits.startsWith('55') ? digits.slice(2) : digits);
}

export function isPhone(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  return value.trim().startsWith('+')
    ? digits.length >= 8 && digits.length <= 15
    : /^(55)?[1-9]{2}9?\d{8}$/.test(digits);
}

export function telHref(value: string): string {
  const digits = value.replace(/\D/g, '');
  return `tel:+${value.trim().startsWith('+') ? digits : `55${digits}`}`;
}
