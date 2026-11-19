import { z } from 'zod';

/** Mirrors the `plan_code` enum in the database. Prices live in the `plans` table, not here. */
export const PLAN_CODES = ['weekly', 'monthly'] as const;
export const planCodeSchema = z.enum(PLAN_CODES);
export type PlanCode = z.infer<typeof planCodeSchema>;

/** Mirrors the `payment_status` enum in the database. */
export const PAYMENT_STATUSES = ['pending', 'confirmed', 'failed', 'expired', 'refunded'] as const;
export const paymentStatusSchema = z.enum(PAYMENT_STATUSES);
export type PaymentStatus = z.infer<typeof paymentStatusSchema>;

/** ADR-07: all user-facing dates are displayed in this time zone. */
export const DISPLAY_TIME_ZONE = 'Africa/Douala';
