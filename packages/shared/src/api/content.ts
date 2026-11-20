import { z } from 'zod';
import { planCodeSchema } from '../plans.ts';

/** §8.1 contracts for the public content routes. Input and output are both validated. */

export const sectionSlugSchema = z.string().regex(/^[a-z0-9-]{1,64}$/);
export const tierSchema = z.enum(['free', 'vip']);
export const resultStatusSchema = z.enum(['pending', 'won', 'lost', 'void']);
export const marketSchema = z.enum([
  '1x2',
  'double_chance',
  'over_under',
  'btts',
  'correct_score',
  'htft',
  'handicap',
  'other',
]);
export type Market = z.infer<typeof marketSchema>;
export type ResultStatus = z.infer<typeof resultStatusSchema>;

// GET /api/sections ---------------------------------------------------------------------------
export const sectionDtoSchema = z.object({
  slug: sectionSlugSchema,
  tier: tierSchema,
  kind: z.enum(['tips', 'page']),
  title: z.string().min(1),
  icon: z.string().min(1),
  locked: z.boolean(),
});
export type SectionDto = z.infer<typeof sectionDtoSchema>;

export const sectionsResponseSchema = z.object({ sections: z.array(sectionDtoSchema) });
export type SectionsResponse = z.infer<typeof sectionsResponseSchema>;

// GET /api/tips?section= ----------------------------------------------------------------------
export const tipsQuerySchema = z.object({ section: sectionSlugSchema });

export const tipLegDtoSchema = z.object({
  sport: z.enum(['football', 'basketball']),
  competition: z.string(),
  home: z.string(),
  away: z.string(),
  kickoffAt: z.iso.datetime({ offset: true }),
  market: marketSchema,
  pick: z.string(),
  odds: z.number().gt(1),
  result: resultStatusSchema,
  finalScore: z.string().nullable(),
});
export type TipLegDto = z.infer<typeof tipLegDtoSchema>;

export const tipDtoSchema = z.object({
  id: z.uuid(),
  publishedAt: z.iso.datetime({ offset: true }),
  confidence: z.number().int().min(1).max(5).nullable(),
  analysis: z.string().nullable(),
  result: resultStatusSchema,
  totalOdds: z.number().gt(1),
  legs: z.array(tipLegDtoSchema).min(1),
});
export type TipDto = z.infer<typeof tipDtoSchema>;

export const tipsResponseSchema = z.object({
  section: sectionDtoSchema,
  tips: z.array(tipDtoSchema),
  /** Watermark code of the session (§7.6), only on VIP content. */
  wm: z.string().optional(),
});
export type TipsResponse = z.infer<typeof tipsResponseSchema>;

export const planDtoSchema = z.object({
  code: planCodeSchema,
  priceXaf: z.number().int().positive(),
  durationDays: z.number().int().positive(),
});
export type PlanDto = z.infer<typeof planDtoSchema>;

/** 402 for a VIP section without access: never any content (INV-02). */
export const lockedResponseSchema = z.object({
  locked: z.literal(true),
  plans: z.array(planDtoSchema),
});
export type LockedResponse = z.infer<typeof lockedResponseSchema>;
