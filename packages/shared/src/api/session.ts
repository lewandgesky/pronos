import { z } from 'zod';
import { planCodeSchema } from '../plans.ts';

/** §8.1 session routes (M4): /api/me, device revocation, account recovery. */
export const deviceDtoSchema = z.object({
  id: z.uuid(),
  label: z.string().nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  lastSeenAt: z.iso.datetime({ offset: true }),
  current: z.boolean(),
});
export type DeviceDto = z.infer<typeof deviceDtoSchema>;

export const meOutputSchema = z.object({
  expiresAt: z.iso.datetime({ offset: true }).nullable(),
  active: z.boolean(),
  plan: planCodeSchema.nullable(),
  devices: z.array(deviceDtoSchema),
});
export type MeOutput = z.infer<typeof meOutputSchema>;

export const recoverStartInputSchema = z
  .object({ phone: z.string().trim().min(9).max(30) })
  .strict();
export const recoverStartOutputSchema = z.object({ challengeId: z.uuid() });
export const recoverVerifyInputSchema = z
  .object({ challengeId: z.uuid(), code: z.string().regex(/^\d{6}$/) })
  .strict();
export const okSchema = z.object({ ok: z.literal(true) });
