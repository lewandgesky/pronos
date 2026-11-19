import { describe, expect, it } from 'vitest';
import { EnvValidationError, parseEnv, serverEnvSchema } from './env.ts';

const secret = 'x'.repeat(32);
const valid = {
  SUPABASE_URL: 'http://127.0.0.1:54321',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key-for-tests',
  PHONE_HMAC_PEPPER: secret,
  JWT_SIGNING_SECRET: secret,
  WATERMARK_SECRET: secret,
};

describe('parseEnv (ADR-13)', () => {
  it('parses a complete environment and applies defaults', () => {
    const env = parseEnv(serverEnvSchema, valid);
    expect(env.JWT_SIGNING_KID).toBe('k1');
  });

  it('refuses to start when a variable is missing, naming it', () => {
    const rest: Record<string, string> = { ...valid };
    delete rest['PHONE_HMAC_PEPPER'];
    expect(() => parseEnv(serverEnvSchema, rest)).toThrow(EnvValidationError);
    try {
      parseEnv(serverEnvSchema, rest);
    } catch (error) {
      expect((error as EnvValidationError).variables).toEqual(['PHONE_HMAC_PEPPER']);
    }
  });

  it('rejects a secret that is too short without echoing its value', () => {
    const weak = 'short-secret';
    try {
      parseEnv(serverEnvSchema, { ...valid, JWT_SIGNING_SECRET: weak });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      expect((error as Error).message).not.toContain(weak);
    }
  });
});
