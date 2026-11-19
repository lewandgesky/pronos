import { parseEnv } from '@pronostics/shared';
import { z } from 'zod';

/**
 * Web server environment (§5, ADR-13), validated at startup by `instrumentation.ts`: the server
 * refuses to boot if a value is missing. Server-only: nothing here is exposed with NEXT_PUBLIC_.
 * Secrets used by later milestones (pepper, JWT, watermark, VAPID) are added with them.
 */
export const webEnvSchema = z
  .object({
    CONTENT_SOURCE: z.enum(['supabase', 'memory']).default('supabase'),
    SUPABASE_URL: z.url().optional(),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(20).optional(),
    VERCEL_ENV: z.enum(['production', 'preview', 'development']).optional(),
  })
  .superRefine((env, ctx) => {
    if (env.CONTENT_SOURCE === 'supabase') {
      if (!env.SUPABASE_URL)
        ctx.addIssue({ code: 'custom', path: ['SUPABASE_URL'], message: 'Required' });
      if (!env.SUPABASE_SERVICE_ROLE_KEY) {
        ctx.addIssue({ code: 'custom', path: ['SUPABASE_SERVICE_ROLE_KEY'], message: 'Required' });
      }
    }
    // The in-memory source is for local development only, never for a deployed environment.
    if (
      env.CONTENT_SOURCE === 'memory' &&
      (env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview')
    ) {
      ctx.addIssue({ code: 'custom', path: ['CONTENT_SOURCE'], message: 'memory is local only' });
    }
  });

export type WebEnv = z.infer<typeof webEnvSchema>;

let cached: WebEnv | undefined;

export function getWebEnv(source: Record<string, string | undefined> = process.env): WebEnv {
  cached ??= parseEnv(webEnvSchema, source);
  return cached;
}
