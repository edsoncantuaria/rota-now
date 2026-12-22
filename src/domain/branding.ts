import { z } from 'zod';
import { base64ToBytes, sniffPhoto } from '../lib/photo';
import { parseGfa, type LogoSize } from './gfa';

/** Limit of the whole data URL of the preview image. */
export const LOGO_MAX_CHARS = 150 * 1024;
export const COMPANY_NAME_MAX = 30;

const DATA_URL = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

/** The declared type, the base64 and the bytes themselves must agree. */
export function isLogoDataUrl(value: string): boolean {
  if (value.length > LOGO_MAX_CHARS) return false;
  const match = DATA_URL.exec(value);
  if (!match || match[2]!.length % 4 !== 0) return false;
  return sniffPhoto(base64ToBytes(match[2]!)) === match[1];
}

const gfa = (size: LogoSize) =>
  z.string().refine((value) => parseGfa(value, size) !== null, { message: 'invalid_graphic' });

export const brandingInput = z
  .object({
    companyName: z.string().trim().max(COMPANY_NAME_MAX).optional(),
    includeLogo: z.boolean().optional(),
    logoDataUrl: z.string().refine(isLogoDataUrl, { message: 'invalid_image' }).optional(),
    logoZpl100x150: gfa('100x150').optional(),
    logoZpl100x50: gfa('100x50').optional(),
  })
  .strict()
  .refine(
    (v) => {
      const logo = [v.logoDataUrl, v.logoZpl100x150, v.logoZpl100x50];
      return logo.every((part) => part === undefined) || logo.every((part) => part !== undefined);
    },
    { message: 'incomplete_logo', path: ['logoDataUrl'] },
  )
  .refine((v) => Object.values(v).some((value) => value !== undefined), { message: 'empty' });

export type BrandingInput = z.infer<typeof brandingInput>;
