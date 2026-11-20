import { EnvValidationError } from '@pronostics/shared';
import { describe, expect, it } from 'vitest';
import { loadRelayEnv } from './env.ts';

const base = {
  RELAY_SHARED_SECRET: 's'.repeat(32),
  SUPABASE_WEBHOOK_URL: 'http://127.0.0.1:54321/functions/v1/payment-webhook',
  RELAY_PUBLIC_URL: 'http://127.0.0.1:8080',
};

function variablesOf(fn: () => unknown): readonly string[] {
  try {
    fn();
  } catch (error) {
    if (error instanceof EnvValidationError) return error.variables;
  }
  throw new Error('expected EnvValidationError');
}

describe('relay env (§5)', () => {
  it('boots with the mock provider by default', () => {
    const env = loadRelayEnv(base);
    expect(env.PAYMENT_PROVIDER).toBe('mock');
    expect(env.PORT).toBe(8080);
  });

  it('requires the MoneyFusion API link in moneyfusion mode', () => {
    expect(variablesOf(() => loadRelayEnv({ ...base, PAYMENT_PROVIDER: 'moneyfusion' }))).toEqual([
      'MONEYFUSION_API_URL',
    ]);
  });

  it('refuses to start if given the service_role key (INV-09)', () => {
    expect(
      variablesOf(() => loadRelayEnv({ ...base, SUPABASE_SERVICE_ROLE_KEY: 'leaked' })),
    ).toEqual(['SUPABASE_SERVICE_ROLE_KEY']);
  });
});
