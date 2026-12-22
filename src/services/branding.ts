import { eq } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { companySettings } from '../db/schema';
import type { BrandingInput } from '../domain/branding';
import { parseGfa, type LogoSize } from '../domain/gfa';

type Row = typeof companySettings.$inferSelect;

const rowOf = (db: AppDb, businessId: string) =>
  db.select().from(companySettings).where(eq(companySettings.businessId, businessId)).get();

const view = (row: Row | undefined) => ({
  companyName: row?.companyName ?? '',
  includeLogo: row?.includeLogo ?? true,
  logo:
    row?.logoDataUrl && row.logoZpl100x150 && row.logoZpl100x50
      ? {
          dataUrl: row.logoDataUrl,
          '100x150': {
            zpl: row.logoZpl100x150,
            width: row.logoWidthDots100x150,
            height: row.logoHeightDots100x150,
          },
          '100x50': {
            zpl: row.logoZpl100x50,
            width: row.logoWidthDots100x50,
            height: row.logoHeightDots100x50,
          },
        }
      : null,
});

export const labelBranding = async (db: AppDb, businessId: string) =>
  view(await rowOf(db, businessId));

/** Changes only the fields that were sent; the three logo fields always travel together. */
export async function saveBranding(
  db: AppDb,
  businessId: string,
  input: BrandingInput,
  now: number,
) {
  const { logoDataUrl, logoZpl100x150, logoZpl100x50 } = input;
  const large = logoZpl100x150 ? parseGfa(logoZpl100x150, '100x150') : null;
  const small = logoZpl100x50 ? parseGfa(logoZpl100x50, '100x50') : null;
  const changes = {
    ...(input.companyName === undefined ? {} : { companyName: input.companyName }),
    ...(input.includeLogo === undefined ? {} : { includeLogo: input.includeLogo }),
    ...(logoDataUrl && large && small
      ? {
          logoDataUrl,
          logoZpl100x150,
          logoZpl100x50,
          logoWidthDots100x150: large.width,
          logoHeightDots100x150: large.height,
          logoWidthDots100x50: small.width,
          logoHeightDots100x50: small.height,
        }
      : {}),
    updatedAt: now,
  };
  await db
    .insert(companySettings)
    .values({ businessId, ...changes })
    .onConflictDoUpdate({ target: companySettings.businessId, set: changes });
  return labelBranding(db, businessId);
}

export async function removeBranding(db: AppDb, businessId: string) {
  await db.delete(companySettings).where(eq(companySettings.businessId, businessId));
  return view(undefined);
}

/** What one label of this size prints: the custom name and, when wanted, the logo graphic. */
export async function brandFor(
  db: AppDb,
  businessId: string,
  size: LogoSize,
  includeLogo?: boolean,
) {
  const row = await rowOf(db, businessId);
  const logo = size === '100x150' ? row?.logoZpl100x150 : row?.logoZpl100x50;
  return {
    name: row?.companyName ?? '',
    logo: (includeLogo ?? row?.includeLogo) && logo ? logo : null,
  };
}
