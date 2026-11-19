import { z } from 'zod';

/**
 * ADR-13 / §5: every app validates its environment at startup and refuses to boot if a value is
 * missing. The error lists variable names only, never values (INV-09).
 */
export class EnvValidationError extends Error {
  readonly variables: readonly string[];

  constructor(variables: readonly string[]) {
    super(`Invalid or missing environment variables: ${variables.join(', ')}`);
    this.name = 'EnvValidationError';
    this.variables = variables;
  }
}

export function parseEnv<S extends z.ZodType>(
  schema: S,
  source: Record<string, string | undefined>,
): z.infer<S> {
  const result = schema.safeParse(source);
  if (!result.success) {
    const names = [
      ...new Set(result.error.issues.map((issue) => issue.path.join('.') || '(root)')),
    ];
    throw new EnvValidationError(names.sort());
  }
  return result.data;
}

/** A secret must be long enough to be a real secret (256 bits as hex or base64 ≈ 32+ chars). */
export const secretSchema = z.string().min(32);

/** Variables shared by the Next.js servers (web, admin) and Edge Functions. Server-only. */
export const serverEnvSchema = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  PHONE_HMAC_PEPPER: secretSchema,
  JWT_SIGNING_SECRET: secretSchema,
  JWT_SIGNING_KID: z.string().min(1).default('k1'),
  WATERMARK_SECRET: secretSchema,
});
export type ServerEnv = z.infer<typeof serverEnvSchema>;
