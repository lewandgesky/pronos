import { parseEnv, secretSchema } from '@pronostics/shared/env';
import { z } from 'zod';

/**
 * Admin server environment (ADR-13), validated at startup by instrumentation.ts.
 *
 * ADMIN_DEV_MODE lets a developer without Docker preview the admin UI with a fake signed-in admin
 * (aal2, chosen role) and an in-memory database. It is refused unless NODE_ENV is "development",
 * which `next build` / `next start` never are, so it cannot be switched on in a deployed app.
 */
export const adminEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
    ADMIN_DEV_MODE: z.enum(['off', 'super_admin', 'editor', 'support']).default('off'),
    SUPABASE_URL: z.url().optional(),
    SUPABASE_PUBLISHABLE_KEY: z.string().min(20).optional(),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(20).optional(),
    // M5: hashes the owner number of a referral code (same pepper as the web app, ADR-04).
    PHONE_HMAC_PEPPER: secretSchema.optional(),
  })
  .superRefine((env, ctx) => {
    if (env.ADMIN_DEV_MODE !== 'off') {
      if (env.NODE_ENV !== 'development') {
        ctx.addIssue({ code: 'custom', path: ['ADMIN_DEV_MODE'], message: 'development only' });
      }
      return;
    }
    for (const key of [
      'SUPABASE_URL',
      'SUPABASE_PUBLISHABLE_KEY',
      'SUPABASE_SERVICE_ROLE_KEY',
    ] as const) {
      if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'Required' });
    }
  });

export type AdminEnv = z.infer<typeof adminEnvSchema>;

let cached: AdminEnv | undefined;

export function getAdminEnv(source: Record<string, string | undefined> = process.env): AdminEnv {
  cached ??= parseEnv(adminEnvSchema, source);
  return cached;
}

export function isDevMode(env: AdminEnv = getAdminEnv()): boolean {
  return env.ADMIN_DEV_MODE !== 'off';
}
