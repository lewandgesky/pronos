import { z } from 'zod';

/**
 * Referral links (§8.1 GET /c/{code}, M5). The code travels in an httpOnly cookie for 30 days and
 * then in the payment order (payments.ref_code); the database decides the referrer (§7.4).
 */
export const REFERRAL_COOKIE = 'ref';
export const REFERRAL_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

/** Same rule as referral_codes.code (^[A-Z0-9]{3,20}$), case-insensitive on input. */
export const referralCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{3,20}$/)
  .transform((code) => code.toUpperCase());

/** Returns the normalized code, or null for anything that is not a well-formed code. */
export function parseReferralCode(raw: string | null | undefined): string | null {
  const parsed = referralCodeSchema.safeParse(raw ?? '');
  return parsed.success ? parsed.data : null;
}

/**
 * In-app browser of TikTok. Markers seen in public user-agent reports; TODO(device): confirm on a
 * real Android and iPhone before the pilot (M5 prompt: "à vérifier sur appareil réel").
 */
const TIKTOK_MARKERS = [/musical_ly/i, /BytedanceWebview/i, /\bTikTok\b/i, /trill_/i];

export function isTikTokInAppBrowser(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  return TIKTOK_MARKERS.some((marker) => marker.test(userAgent));
}

/**
 * Link that asks the phone to reopen a URL in the default browser. Android: an intent URL (Chrome
 * opens it, the user can pick another browser). iOS has no such scheme: the plain https link is
 * returned and the page shows the "··· > Open in browser" hint.
 */
export function openInBrowserHref(url: string, userAgent: string | null | undefined): string {
  if (userAgent && /android/i.test(userAgent)) {
    const target = new URL(url);
    const fallback = encodeURIComponent(target.toString());
    return `intent://${target.host}${target.pathname}${target.search}#Intent;scheme=https;S.browser_fallback_url=${fallback};end`;
  }
  return url;
}
