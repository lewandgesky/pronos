import { parseEnv, secretSchema } from '@pronostics/shared';
import { z } from 'zod';

/**
 * Web server environment (§5, ADR-13), validated at startup by `instrumentation-node.ts`: the
 * server refuses to boot if a value is missing. Server-only: nothing here is NEXT_PUBLIC_.
 * - M3 payments: phone pepper (ADR-04) and public URL of the app (return page after payment).
 * - M4 sessions: JWT signing key with its kid (+ optional previous key during a rotation) and the
 *   watermark secret. RECOVERY_PROOF selects the one-time code channel (O-05): "none" disables
 *   account recovery; "dev" prints codes on the server console and is refused when deployed.
 */
export const webEnvSchema = z
  .object({
    CONTENT_SOURCE: z.enum(['supabase', 'memory']).default('supabase'),
    SUPABASE_URL: z.url().optional(),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(20).optional(),
    PHONE_HMAC_PEPPER: secretSchema.optional(),
    PUBLIC_APP_URL: z.url().optional(),
    JWT_SIGNING_SECRET: secretSchema.optional(),
    JWT_SIGNING_KID: z
      .string()
      .regex(/^[a-z0-9-]{1,16}$/)
      .default('k1'),
    JWT_PREVIOUS_SECRET: secretSchema.optional(),
    JWT_PREVIOUS_KID: z
      .string()
      .regex(/^[a-z0-9-]{1,16}$/)
      .optional(),
    WATERMARK_SECRET: secretSchema.optional(),
    RECOVERY_PROOF: z.enum(['none', 'dev']).default('none'),
    VERCEL_ENV: z.enum(['production', 'preview', 'development']).optional(),
  })
  .superRefine((env, ctx) => {
    const require = (key: keyof typeof env) => {
      if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'Required' });
    };
    if (env.CONTENT_SOURCE === 'supabase') {
      require('SUPABASE_URL');
      require('SUPABASE_SERVICE_ROLE_KEY');
      require('PHONE_HMAC_PEPPER');
      require('PUBLIC_APP_URL');
      require('JWT_SIGNING_SECRET');
      require('WATERMARK_SECRET');
    }
    if (Boolean(env.JWT_PREVIOUS_SECRET) !== Boolean(env.JWT_PREVIOUS_KID)) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_PREVIOUS_KID'],
        message: 'Secret and kid go together',
      });
    }
    const deployed = env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview';
    // The in-memory source and the dev code channel are for local development only.
    if (env.CONTENT_SOURCE === 'memory' && deployed) {
      ctx.addIssue({ code: 'custom', path: ['CONTENT_SOURCE'], message: 'memory is local only' });
    }
    if (env.RECOVERY_PROOF === 'dev' && deployed) {
      ctx.addIssue({ code: 'custom', path: ['RECOVERY_PROOF'], message: 'dev is local only' });
    }
  });

export type WebEnv = z.infer<typeof webEnvSchema>;

let cached: WebEnv | undefined;

export function getWebEnv(source: Record<string, string | undefined> = process.env): WebEnv {
  cached ??= parseEnv(webEnvSchema, source);
  return cached;
}
