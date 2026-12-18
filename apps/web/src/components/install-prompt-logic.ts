/**
 * PWA install invitation: pure decision logic (unit-tested), used by install-prompt.tsx.
 *
 * - Android / desktop Chromium: the browser fires `beforeinstallprompt`; we keep it and show our
 *   own sheet with an "Install" button that calls `prompt()`.
 * - iPhone / iPad Safari: no install API; the sheet shows the 3 manual steps (Share > Add to
 *   Home Screen).
 * - Never in the installed app, never inside the TikTok webview (it has its own banner), never
 *   on the payment pages. Shown once a day, on 4 different days, then no more (Q-55).
 */

export const INSTALL_KEY = 'pwa-install-shown';
/** The invitation comes back each day, on this many days in total. */
export const INSTALL_MAX_DAYS = 4;
/** Lets the page render and the visitor look around before asking. */
export const INSTALL_DELAY_MS = 4_000;

export type InstallMode = 'native' | 'ios';

export interface InstallContext {
  userAgent: string;
  maxTouchPoints: number;
  standalone: boolean;
  pathname: string;
  /** A `beforeinstallprompt` event is available. */
  canPrompt: boolean;
  shown: InstallShown | null;
  /** Today on the device, see `localDay`. */
  today: string;
}

/** Days on which the sheet was shown so far, and the last one (YYYY-MM-DD, device time). */
export interface InstallShown {
  days: number;
  lastDay: string;
}

export function isIos(userAgent: string, maxTouchPoints: number): boolean {
  return (
    /iphone|ipad|ipod/i.test(userAgent) || (/macintosh/i.test(userAgent) && maxTouchPoints > 1)
  );
}

/** Safari itself: other iOS browsers (Chrome, Firefox...) cannot add to the home screen before iOS 16.4 and word the menu differently. */
function isIosSafari(userAgent: string): boolean {
  return !/crios|fxios|edgios|opios|mercury|gsa\//i.test(userAgent);
}

function isInAppWebview(userAgent: string): boolean {
  return /musical_ly|bytedance|tiktok|fban|fbav|instagram|; wv\)/i.test(userAgent);
}

export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Stored as "<days>:<last day>". */
export function parseShown(raw: string | null): InstallShown | null {
  const match = /^(\d{1,3}):(\d{4}-\d{2}-\d{2})$/.exec(raw ?? '');
  return match?.[1] && match[2] ? { days: Number(match[1]), lastDay: match[2] } : null;
}

export function recordShown(shown: InstallShown | null, today: string): InstallShown {
  return shown?.lastDay === today ? shown : { days: (shown?.days ?? 0) + 1, lastDay: today };
}

export function installMode(ctx: InstallContext): InstallMode | null {
  if (ctx.standalone) return null;
  if (ctx.pathname.startsWith('/pay')) return null;
  if (isInAppWebview(ctx.userAgent)) return null;
  if (ctx.shown && (ctx.shown.lastDay === ctx.today || ctx.shown.days >= INSTALL_MAX_DAYS)) {
    return null;
  }
  if (ctx.canPrompt) return 'native';
  if (isIos(ctx.userAgent, ctx.maxTouchPoints) && isIosSafari(ctx.userAgent)) return 'ios';
  return null;
}
