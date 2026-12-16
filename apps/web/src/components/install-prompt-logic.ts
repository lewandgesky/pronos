/**
 * PWA install invitation: pure decision logic (unit-tested), used by install-prompt.tsx.
 *
 * - Android / desktop Chromium: the browser fires `beforeinstallprompt`; we keep it and show our
 *   own sheet with an "Install" button that calls `prompt()`.
 * - iPhone / iPad Safari: no install API; the sheet shows the 3 manual steps (Share > Add to
 *   Home Screen).
 * - Never in the installed app, never inside the TikTok webview (it has its own banner), never
 *   on the payment pages, and not again for 7 days after "Later".
 */

export const INSTALL_DISMISS_KEY = 'pwa-install-dismissed-at';
export const INSTALL_SNOOZE_MS = 7 * 24 * 3_600_000;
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
  dismissedAt: number | null;
  now: number;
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

export function parseDismissedAt(raw: string | null): number | null {
  if (raw === null) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function installMode(ctx: InstallContext): InstallMode | null {
  if (ctx.standalone) return null;
  if (ctx.pathname.startsWith('/pay')) return null;
  if (isInAppWebview(ctx.userAgent)) return null;
  if (ctx.dismissedAt !== null && ctx.now - ctx.dismissedAt < INSTALL_SNOOZE_MS) return null;
  if (ctx.canPrompt) return 'native';
  if (isIos(ctx.userAgent, ctx.maxTouchPoints) && isIosSafari(ctx.userAgent)) return 'ios';
  return null;
}
