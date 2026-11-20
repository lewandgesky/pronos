import { parseEnv, secretSchema } from '@pronostics/shared';
import { z } from 'zod';

/**
 * §5: the relay holds the MoneyFusion link and the shared secret with the Edge Functions.
 * It NEVER holds SUPABASE_SERVICE_ROLE_KEY (no direct database access).
 *
 * MONEYFUSION_API_URL replaces the blueprint's MONEYFUSION_API_KEY: per the official docs the
 * credential is the per-application "API link" from the dashboard (plus IP allow-listing), not
 * an API key header. It is a secret all the same.
 */
export const relayEnvSchema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    RELAY_SHARED_SECRET: secretSchema,
    SUPABASE_WEBHOOK_URL: z.url(),
    RELAY_PUBLIC_URL: z.url(),
    RELAY_STORE_PATH: z.string().min(1).default('relay-store.sqlite'),
    PAYMENT_PROVIDER: z.enum(['mock', 'moneyfusion']).default('mock'),
    MONEYFUSION_API_URL: z.url().optional(),
    MONEYFUSION_STATUS_URL: z.url().default('https://pay.moneyfusion.net/paiementNotif'),
    SUPABASE_SERVICE_ROLE_KEY: z
      .never({ error: 'The relay must not hold the service_role key' })
      .optional(),
  })
  .refine((env) => env.PAYMENT_PROVIDER !== 'moneyfusion' || env.MONEYFUSION_API_URL, {
    path: ['MONEYFUSION_API_URL'],
    error: 'Required when PAYMENT_PROVIDER=moneyfusion',
  });

export type RelayEnv = z.infer<typeof relayEnvSchema>;

export function loadRelayEnv(source: Record<string, string | undefined>): RelayEnv {
  return parseEnv(relayEnvSchema, source);
}
