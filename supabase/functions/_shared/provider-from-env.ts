import { FapshiProvider, MockCollectProvider, type CollectProvider } from './fapshi.ts';

/**
 * Picks the collection provider from the Edge Function environment:
 * - PAYMENT_PROVIDER=fapshi (default): FAPSHI_ENV (sandbox | live), FAPSHI_API_USER, FAPSHI_API_KEY.
 * - PAYMENT_PROVIDER=mock: CI and local stacks only. Refused when FAPSHI_ENV=live, so a live
 *   project can never run the mock by mistake.
 * Values are never printed, only variable names.
 */
export function providerFromEnv(get: (name: string) => string | undefined): CollectProvider {
  const kind = get('PAYMENT_PROVIDER') ?? 'fapshi';
  const environment = get('FAPSHI_ENV') ?? 'sandbox';
  if (environment !== 'sandbox' && environment !== 'live') {
    throw new Error('FAPSHI_ENV must be sandbox or live');
  }
  if (kind === 'mock') {
    if (environment === 'live')
      throw new Error('PAYMENT_PROVIDER=mock is refused with FAPSHI_ENV=live');
    return new MockCollectProvider();
  }
  if (kind !== 'fapshi') throw new Error('PAYMENT_PROVIDER must be fapshi or mock');
  const apiUser = get('FAPSHI_API_USER');
  const apiKey = get('FAPSHI_API_KEY');
  if (!apiUser || !apiKey) throw new Error('missing FAPSHI_API_USER or FAPSHI_API_KEY');
  return new FapshiProvider({ environment, apiUser, apiKey });
}
