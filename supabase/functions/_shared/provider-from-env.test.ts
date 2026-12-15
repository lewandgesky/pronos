import { describe, expect, it } from 'vitest';
import { FapshiProvider, MockCollectProvider } from './fapshi.ts';
import { providerFromEnv } from './provider-from-env.ts';

const env = (values: Record<string, string>) => (name: string) => values[name];

describe('provider selection', () => {
  it('uses Fapshi by default and requires its keys', () => {
    expect(() => providerFromEnv(env({}))).toThrow(/FAPSHI_API_USER/);
    expect(providerFromEnv(env({ FAPSHI_API_USER: 'u', FAPSHI_API_KEY: 'k' }))).toBeInstanceOf(
      FapshiProvider,
    );
  });

  it('allows the mock outside live only', () => {
    expect(providerFromEnv(env({ PAYMENT_PROVIDER: 'mock' }))).toBeInstanceOf(MockCollectProvider);
    expect(() => providerFromEnv(env({ PAYMENT_PROVIDER: 'mock', FAPSHI_ENV: 'live' }))).toThrow();
  });

  it('refuses unknown values', () => {
    expect(() => providerFromEnv(env({ PAYMENT_PROVIDER: 'moneyfusion' }))).toThrow();
    expect(() => providerFromEnv(env({ FAPSHI_ENV: 'prod' }))).toThrow();
  });
});
