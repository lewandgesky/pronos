import { EnvValidationError, parseEnv } from '@pronostics/shared';
import { describe, expect, it } from 'vitest';
import { webEnvSchema } from './env.ts';

function variables(source: Record<string, string>): readonly string[] {
  try {
    parseEnv(webEnvSchema, source);
  } catch (error) {
    if (error instanceof EnvValidationError) return error.variables;
  }
  return [];
}

describe('web env (ADR-13)', () => {
  it('requires Supabase credentials, the phone pepper and the public URL by default', () => {
    expect(variables({})).toEqual([
      'PHONE_HMAC_PEPPER',
      'PUBLIC_APP_URL',
      'SUPABASE_SERVICE_ROLE_KEY',
      'SUPABASE_URL',
    ]);
  });

  it('accepts the in-memory source locally', () => {
    expect(variables({ CONTENT_SOURCE: 'memory' })).toEqual([]);
  });

  it('refuses the in-memory source on a deployed environment', () => {
    expect(variables({ CONTENT_SOURCE: 'memory', VERCEL_ENV: 'production' })).toEqual([
      'CONTENT_SOURCE',
    ]);
    expect(variables({ CONTENT_SOURCE: 'memory', VERCEL_ENV: 'preview' })).toEqual([
      'CONTENT_SOURCE',
    ]);
  });
});
