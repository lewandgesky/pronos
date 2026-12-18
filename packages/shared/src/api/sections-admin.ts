import { z } from 'zod';
import { sectionSlugSchema, tierSchema } from './content.ts';

/**
 * §8.3 contracts for managing the hub sections from the admin (super_admin). The database
 * re-checks everything (admin_*_section); these schemas reject malformed input early.
 */

/** Lowercase words joined by dashes, e.g. "scorers-vip"; fixed once created (tips point to it). */
export const newSectionSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .max(64);

const title = z.string().trim().min(1).max(40);

export const sectionWriteSchema = z.object({
  tier: tierSchema,
  titleFr: title,
  titleEn: title,
  /** Key of the icon set (packages/ui). */
  icon: z.string().regex(/^[a-z0-9-]{1,40}$/),
  sortOrder: z.number().int().min(-99_999).max(999_999),
  /** Minimum total odds of a ticket in this section (e.g. 50 for "+50 Odds VIP"), or none. */
  minTotalOdds: z.number().gt(1).lte(10_000).nullable(),
  active: z.boolean(),
});
export type SectionWrite = z.infer<typeof sectionWriteSchema>;

export const createSectionInputSchema = sectionWriteSchema.extend({ slug: newSectionSlugSchema });
export const updateSectionInputSchema = sectionWriteSchema.extend({ slug: sectionSlugSchema });
export const deleteSectionInputSchema = z.object({ slug: sectionSlugSchema });
export const slugOutputSchema = z.object({ slug: sectionSlugSchema });

export const adminSectionDetailSchema = sectionWriteSchema.extend({
  slug: sectionSlugSchema,
  /** 'page' = built-in page rendered by code (privacy, track record): not deletable, stays free. */
  kind: z.enum(['tips', 'page']),
  tipCount: z.number().int().nonnegative(),
});
export type AdminSectionDetail = z.infer<typeof adminSectionDetailSchema>;
export const listAllSectionsOutputSchema = z.object({
  sections: z.array(adminSectionDetailSchema),
});

/** Stable P0001 codes of the admin_*_section functions. */
export const SECTION_ERROR_CODES = [
  'invalid_slug',
  'slug_taken',
  'invalid_tier',
  'title_required',
  'invalid_icon',
  'invalid_sort_order',
  'invalid_min_odds',
  'tier_locked',
  'page_is_free',
  'section_has_tips',
  'builtin_section',
] as const;
