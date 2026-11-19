import { parseEnv, secretSchema } from '@pronostics/shared';
import { z } from 'zod';

/**
 * §5: the relay holds the MoneyFusion key and the shared secret with Edge Functions.
 * It NEVER holds SUPABASE_SERVICE_ROLE_KEY (no direct DB access).
 */
export const relayEnvSchema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    RELAY_SHARED_SECRET: secretSchema,
    SUPABASE_WEBHOOK_URL: z.url(),
    PAYMENT_PROVIDER: z.enum(['mock', 'moneyfusion']).default('mock'),
    MONEYFUSION_API_KEY: z.string().min(1).optional(),
    SUPABASE_SERVICE_ROLE_KEY: z
      .never({ error: 'The relay must not hold the service_role key' })
      .optional(),
  })
  .refine((env) => env.PAYMENT_PROVIDER !== 'moneyfusion' || env.MONEYFUSION_API_KEY, {
    path: ['MONEYFUSION_API_KEY'],
    error: 'Required when PAYMENT_PROVIDER=moneyfusion',
  });

export type RelayEnv = z.infer<typeof relayEnvSchema>;

export function loadRelayEnv(source: Record<string, string | undefined>): RelayEnv {
  return parseEnv(relayEnvSchema, source);
}
