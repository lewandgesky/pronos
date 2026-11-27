import { z } from 'zod';

/** §8.3 contracts for referral codes, commissions and payouts (M5, super_admin only). */

const code = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{3,20}$/)
  .transform((c) => c.toUpperCase());
const ownerName = z.string().trim().min(1).max(80);
const pct = z.number().min(0).max(100).multipleOf(0.01);
const xaf = z.number().int().min(0).max(1_000_000);
const capWeeks = z.number().int().min(1).max(520);

const creatorRates = z.object({ kind: z.literal('creator'), firstPct: pct, renewalPct: pct });
const ambassadorRates = z.object({
  kind: z.literal('ambassador'),
  firstFlatWeeklyXaf: xaf,
  firstFlatMonthlyXaf: xaf,
  renewalFlatWeeklyXaf: xaf,
});
export const referralRatesSchema = z.discriminatedUnion('kind', [creatorRates, ambassadorRates]);
export type ReferralRates = z.infer<typeof referralRatesSchema>;

/** Creation. The owner number is hashed by the admin BFF and never stored in clear (INV-03). */
export const createReferralCodeInputSchema = z.object({
  code,
  ownerName,
  ownerPhone: z.string().trim().min(9).max(30).nullable(),
  rates: referralRatesSchema,
  capWeeks,
});
export type CreateReferralCodeInput = z.infer<typeof createReferralCodeInputSchema>;

/** Update: the code, its kind and its owner number never change. */
export const updateReferralCodeInputSchema = z.object({
  code,
  ownerName,
  rates: referralRatesSchema,
  capWeeks,
  active: z.boolean(),
});
export type UpdateReferralCodeInput = z.infer<typeof updateReferralCodeInputSchema>;

export const adminReferralCodeSchema = z.object({
  code: z.string(),
  ownerName: z.string(),
  hasOwnerPhone: z.boolean(),
  rates: referralRatesSchema,
  capWeeks: z.number().int(),
  active: z.boolean(),
  totalReferrals: z.number().int(),
  activeReferrals: z.number().int(),
  revenueXaf: z.number().int(),
  pendingXaf: z.number().int(),
  availableXaf: z.number().int(),
  frozenXaf: z.number().int(),
  paidXaf: z.number().int(),
  /** Available commissions not yet attached to a payout. */
  payableXaf: z.number().int(),
});
export type AdminReferralCode = z.infer<typeof adminReferralCodeSchema>;

export const commissionStatusSchema = z.enum(['pending', 'available', 'frozen', 'paid', 'void']);
export const adminCommissionSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  amountXaf: z.number().int(),
  weeks: z.number().int(),
  status: commissionStatusSchema,
  availableAt: z.iso.datetime({ offset: true }),
  payoutId: z.uuid().nullable(),
  createdAt: z.iso.datetime({ offset: true }),
});
export type AdminCommission = z.infer<typeof adminCommissionSchema>;

export const payoutStatusSchema = z.enum(['requested', 'paid', 'failed']);
export const adminPayoutSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  amountXaf: z.number().int(),
  status: payoutStatusSchema,
  providerRef: z.string().nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  paidAt: z.iso.datetime({ offset: true }).nullable(),
  commissions: z.number().int(),
});
export type AdminPayout = z.infer<typeof adminPayoutSchema>;

export const listReferralCodesOutputSchema = z.object({ codes: z.array(adminReferralCodeSchema) });
export const listCommissionsInputSchema = z.object({ code: code.optional() });
export const listCommissionsOutputSchema = z.object({
  commissions: z.array(adminCommissionSchema),
});
export const listPayoutsOutputSchema = z.object({
  payouts: z.array(adminPayoutSchema),
  minPayoutXaf: z.number().int(),
});
export const codeOutputSchema = z.object({ code: z.string() });
export const createPayoutInputSchema = z.object({ code });
export const markPayoutPaidInputSchema = z.object({
  id: z.uuid(),
  providerRef: z.string().trim().max(100).nullable(),
});

/** Stable P0001 codes raised by the referral SQL functions (mapped to 422). */
export const REFERRAL_ERROR_CODES = [
  'invalid_code',
  'invalid_phone',
  'owner_name_required',
  'code_taken',
  'invalid_kind',
  'invalid_cap',
  'invalid_rates',
  'owner_phone_required',
  'not_found',
  'below_min_payout',
  'invalid_state',
] as const;
