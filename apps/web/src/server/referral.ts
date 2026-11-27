import { parseReferralCode, REFERRAL_COOKIE, REFERRAL_COOKIE_MAX_AGE } from '@pronostics/shared';
import { getServiceDb, rpc } from './db.ts';
import { z } from 'zod';

/**
 * GET /c/{code} (§8.1, M5): sets the `ref` cookie (httpOnly, 30 days) for an active code, then
 * redirects to `/`. An unknown, inactive or malformed code is ignored silently. Framework-free.
 */
export interface ReferralLinkResult {
  location: string;
  setCookie: string | null;
}

export async function handleReferralLink(
  rawCode: string,
  secure: boolean,
  isActive: (code: string) => Promise<boolean>,
): Promise<ReferralLinkResult> {
  // Relative location: behind a proxy or tunnel the request URL may carry the internal host.
  const home = '/';
  const code = parseReferralCode(rawCode);
  if (!code) return { location: home, setCookie: null };
  // A lookup failure never blocks the visitor: the code is just not recorded.
  const active = await isActive(code).catch(() => false);
  if (!active) return { location: home, setCookie: null };
  return {
    location: home,
    setCookie: `${REFERRAL_COOKIE}=${code}; Path=/; Max-Age=${String(REFERRAL_COOKIE_MAX_AGE)}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`,
  };
}

/**
 * fn_referral_code_active in the database. In the in-memory demo mode there is no database: any
 * well-formed code is accepted (payments are unavailable there anyway).
 */
export async function isActiveReferralCode(code: string): Promise<boolean> {
  const db = getServiceDb();
  if (!db) return true;
  return z.boolean().parse(await rpc(db, 'fn_referral_code_active', { p_code: code }));
}
