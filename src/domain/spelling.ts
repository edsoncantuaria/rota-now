/* Brazilian street names are written more than one way (Souza/Sousa, Luiz/Luis, Mello/Melo). */

/** Folds one lowercase word without accents so that both spellings compare equal. */
export const foldSpelling = (word: string): string =>
  word
    .replace(/ph/g, 'f')
    .replace(/th/g, 't')
    .replace(/y/g, 'i')
    .replace(/z/g, 's')
    .replace(/([b-df-hj-np-tv-xz])\1/g, '$1');

const SWAPS: [RegExp, string][] = [
  [/(?<=[aeiouáéíóú])z(?=[aeiou])/i, 's'],
  [/(?<=[aeiouáéíóú])s(?=[aeiou])/i, 'z'],
  [/(?<=[aeiou])z\b/i, 's'],
  [/ss/i, 'ç'],
  [/ç/i, 'ss'],
  [/ll/i, 'l'],
  [/th/i, 't'],
];

/** Up to `limit` other ways to write the street, each changing one thing. */
export function spellingVariants(street: string, limit = 2): string[] {
  const out: string[] = [];
  for (const [pattern, replacement] of SWAPS) {
    const variant = street.replace(pattern, replacement);
    if (variant !== street && !out.includes(variant)) out.push(variant);
    if (out.length === limit) break;
  }
  return out;
}
