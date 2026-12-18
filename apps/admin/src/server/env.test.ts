import { EnvValidationError, parseEnv } from '@pronostics/shared/env';
import { describe, expect, it } from 'vitest';
import { adminEnvSchema } from './env.ts';

function variables(source: Record<string, string>): readonly string[] {
  try {
    parseEnv(adminEnvSchema, source);
  } catch (error) {
    if (error instanceof EnvValidationError) return error.variables;
  }
  return [];
}

const supabase = {
  SUPABASE_URL: 'http://127.0.0.1:54321',
  SUPABASE_PUBLISHABLE_KEY: 'publishable-key-for-tests',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key-for-tests',
};

describe('admin env (ADR-13)', () => {
  it('requires the Supabase keys in normal mode', () => {
    expect(variables({})).toEqual([
      'SUPABASE_PUBLISHABLE_KEY',
      'SUPABASE_SERVICE_ROLE_KEY',
      'SUPABASE_URL',
    ]);
    expect(variables(supabase)).toEqual([]);
  });

  it('allows the dev mode only with NODE_ENV=development', () => {
    expect(variables({ NODE_ENV: 'development', ADMIN_DEV_MODE: 'editor' })).toEqual([]);
  });

  it('refuses the dev mode in a production build (fake admin can never reach a deployment)', () => {
    expect(
      variables({ NODE_ENV: 'production', ADMIN_DEV_MODE: 'super_admin', ...supabase }),
    ).toEqual(['ADMIN_DEV_MODE']);
    expect(variables({ ADMIN_DEV_MODE: 'super_admin', ...supabase })).toEqual(['ADMIN_DEV_MODE']);
  });
});
