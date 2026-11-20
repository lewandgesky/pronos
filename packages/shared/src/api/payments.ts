import { z } from 'zod';
import { paymentStatusSchema, planCodeSchema } from '../plans.ts';

/** §8.1 payment routes. The phone is validated again server-side (Cameroon mobile, M3). */
export const createPaymentInputSchema = z
  .object({
    phone: z.string().trim().min(9).max(30),
    plan: planCodeSchema,
    promoCode: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9]{3,20}$/)
      .optional(),
  })
  .strict();
export type CreatePaymentRequest = z.infer<typeof createPaymentInputSchema>;

export const createPaymentOutputSchema = z.object({
  orderId: z.uuid(),
  paymentUrl: z.url(),
});
export type CreatePaymentOutput = z.infer<typeof createPaymentOutputSchema>;

export const paymentStatusOutputSchema = z.object({ status: paymentStatusSchema });
export type PaymentStatusOutput = z.infer<typeof paymentStatusOutputSchema>;
