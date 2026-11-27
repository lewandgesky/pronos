import { z } from 'zod';
import { marketSchema, resultStatusSchema, sectionSlugSchema } from './content.ts';

/** §8.3 contracts for the admin BFF (M2: tips). Input and output are both validated. */

export const ADMIN_ROLES = ['super_admin', 'editor', 'support'] as const;
export const adminRoleSchema = z.enum(ADMIN_ROLES);
export type AdminRole = z.infer<typeof adminRoleSchema>;

export const tipStatusSchema = z.enum(['draft', 'scheduled', 'published', 'cancelled']);
export type TipStatus = z.infer<typeof tipStatusSchema>;

const text = (max: number) => z.string().trim().min(1).max(max);
const isoDateTime = z.iso.datetime({ offset: true });

export const legInputSchema = z.object({
  sport: z.enum(['football', 'basketball']),
  competition: text(80),
  home: text(60),
  away: text(60),
  kickoffAt: isoDateTime,
  market: marketSchema,
  pick: text(80),
  odds: z.number().gt(1).lte(1000),
});
export type LegInput = z.infer<typeof legInputSchema>;

export const tipInputSchema = z.object({
  section: sectionSlugSchema,
  confidence: z.number().int().min(1).max(5).nullable(),
  analysis: z.string().trim().max(2000).nullable(),
  legs: z.array(legInputSchema).max(20),
});
export type TipInput = z.infer<typeof tipInputSchema>;

export const tipIdInputSchema = z.object({ id: z.uuid() });
export const updateDraftTipInputSchema = tipInputSchema.extend({ id: z.uuid() });
export const scheduleTipInputSchema = z.object({
  id: z.uuid(),
  publishAt: isoDateTime,
  force: z.boolean().default(false),
});
export const publishTipInputSchema = z.object({ id: z.uuid(), force: z.boolean().default(false) });
export const cancelTipInputSchema = z.object({
  id: z.uuid(),
  reason: z.string().trim().min(3).max(300),
});
export const updateTipAnalysisInputSchema = z.object({
  id: z.uuid(),
  analysis: z.string().trim().max(2000).nullable(),
});
export const createTipsBulkInputSchema = z.object({ tips: z.array(tipInputSchema).min(1).max(50) });
export const listTipsInputSchema = z.object({ status: tipStatusSchema.optional() });
export const emptyInputSchema = z.object({}).strict();

export const okOutputSchema = z.object({ ok: z.literal(true) });
export const idOutputSchema = z.object({ id: z.uuid() });
export const idsOutputSchema = z.object({ ids: z.array(z.uuid()) });
export const publishOutputSchema = z.object({ contentVersion: z.number().int().nonnegative() });

export const adminLegSchema = legInputSchema.extend({
  competition: z.string(),
  home: z.string(),
  away: z.string(),
  pick: z.string(),
  result: resultStatusSchema,
  finalScore: z.string().nullable(),
});
export const adminTipSchema = z.object({
  id: z.uuid(),
  section: sectionSlugSchema,
  status: tipStatusSchema,
  publishAt: isoDateTime.nullable(),
  publishedAt: isoDateTime.nullable(),
  confidence: z.number().int().min(1).max(5).nullable(),
  analysis: z.string().nullable(),
  result: resultStatusSchema,
  cancelledReason: z.string().nullable(),
  /** M7: send a "new tip" notification when this tip is published. */
  notifyOnPublish: z.boolean().default(false),
  legs: z.array(adminLegSchema),
});
export type AdminTip = z.infer<typeof adminTipSchema>;
export const listTipsOutputSchema = z.object({ tips: z.array(adminTipSchema) });

export const adminSectionSchema = z.object({
  slug: sectionSlugSchema,
  tier: z.enum(['free', 'vip']),
  title: z.object({ fr: z.string(), en: z.string() }),
  minTotalOdds: z.number().nullable(),
});
export type AdminSection = z.infer<typeof adminSectionSchema>;
export const listSectionsOutputSchema = z.object({ sections: z.array(adminSectionSchema) });

/** Business error codes raised by the database (SQLSTATE P0001), shown translated in the UI. */
export const TIP_ERROR_CODES = [
  'section_not_found',
  'section_not_tips',
  'invalid_legs',
  'invalid_batch',
  'batch_too_large',
  'tip_not_found',
  'not_editable',
  'only_drafts_deletable',
  'invalid_transition',
  'publish_at_in_past',
  'no_legs',
  'kickoff_too_soon',
  'odds_below_threshold',
  'force_requires_super_admin',
  'reason_required',
  'tip_immutable',
] as const;
export type TipErrorCode = (typeof TIP_ERROR_CODES)[number];

/** M6 §7.5: settle one match (won, lost, void) after kickoff; a correction needs a reason. */
export const settleLegInputSchema = z.object({
  id: z.uuid(),
  position: z.number().int().min(1).max(20),
  result: z.enum(['won', 'lost', 'void']),
  finalScore: z
    .string()
    .trim()
    .regex(/^\d{1,3}-\d{1,3}$/)
    .nullable(),
  reason: z.string().trim().min(3).max(300).nullable(),
});
export type SettleLegInput = z.infer<typeof settleLegInputSchema>;
export const settleLegOutputSchema = z.object({ ticketResult: resultStatusSchema });

/** Stable P0001 codes of admin_settle_leg (reason_required is shared with the tip codes). */
export const SETTLE_ERROR_CODES = [
  'not_settleable',
  'leg_not_found',
  'kickoff_not_passed',
  'invalid_result',
  'invalid_score',
] as const;
