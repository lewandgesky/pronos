import { EnvValidationError, parseEnv } from '@pronostics/shared/env';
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
  it('requires Supabase, payment and session secrets by default', () => {
    expect(variables({})).toEqual([
      'JWT_SIGNING_SECRET',
      'PHONE_HMAC_PEPPER',
      'PUBLIC_APP_URL',
      'SUPABASE_SERVICE_ROLE_KEY',
      'SUPABASE_URL',
      'WATERMARK_SECRET',
    ]);
  });

  it('refuses the dev recovery channel on a deployed environment', () => {
    expect(
      variables({ CONTENT_SOURCE: 'memory', RECOVERY_PROOF: 'dev', VERCEL_ENV: 'preview' }),
    ).toEqual(['CONTENT_SOURCE', 'RECOVERY_PROOF']);
  });

  it('needs the WhatsApp Cloud API settings when that channel is chosen', () => {
    expect(variables({ CONTENT_SOURCE: 'memory', RECOVERY_PROOF: 'whatsapp' })).toEqual([
      'WHATSAPP_ACCESS_TOKEN',
      'WHATSAPP_PHONE_NUMBER_ID',
      'WHATSAPP_TEMPLATE_NAME',
    ]);
    expect(
      variables({
        CONTENT_SOURCE: 'memory',
        RECOVERY_PROOF: 'whatsapp',
        WHATSAPP_ACCESS_TOKEN: 'EAAG'.repeat(10),
        WHATSAPP_PHONE_NUMBER_ID: '1234567890',
        WHATSAPP_TEMPLATE_NAME: 'recovery_code',
      }),
    ).toEqual([]);
  });

  it('needs the previous kid together with the previous secret (rotation)', () => {
    expect(variables({ CONTENT_SOURCE: 'memory', JWT_PREVIOUS_SECRET: 'x'.repeat(32) })).toEqual([
      'JWT_PREVIOUS_KID',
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
