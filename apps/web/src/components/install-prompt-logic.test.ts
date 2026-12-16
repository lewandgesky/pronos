import { describe, expect, it } from 'vitest';
import {
  INSTALL_SNOOZE_MS,
  installMode,
  parseDismissedAt,
  type InstallContext,
} from './install-prompt-logic.ts';

const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 14; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';
const IPAD_DESKTOP_MODE =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
const TIKTOK_ANDROID = `${ANDROID_CHROME} musical_ly_2023405030 BytedanceWebview/d8a21c6`;
const ANDROID_WEBVIEW =
  'Mozilla/5.0 (Linux; Android 14; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36';

const NOW = 1_800_000_000_000;

function ctx(overrides: Partial<InstallContext> = {}): InstallContext {
  return {
    userAgent: ANDROID_CHROME,
    maxTouchPoints: 5,
    standalone: false,
    pathname: '/',
    canPrompt: true,
    dismissedAt: null,
    now: NOW,
    ...overrides,
  };
}

describe('installMode', () => {
  it('offers the native install when the browser provided the install event', () => {
    expect(installMode(ctx())).toBe('native');
  });

  it('shows the manual steps on iPhone Safari and on an iPad in desktop mode', () => {
    expect(installMode(ctx({ userAgent: IPHONE_SAFARI, canPrompt: false }))).toBe('ios');
    expect(installMode(ctx({ userAgent: IPAD_DESKTOP_MODE, canPrompt: false }))).toBe('ios');
  });

  it('stays silent where installing is impossible or already done', () => {
    expect(installMode(ctx({ standalone: true }))).toBeNull();
    expect(installMode(ctx({ canPrompt: false }))).toBeNull(); // Android, no event (yet)
    expect(installMode(ctx({ userAgent: IPHONE_CHROME, canPrompt: false }))).toBeNull();
    expect(installMode(ctx({ userAgent: TIKTOK_ANDROID }))).toBeNull();
    expect(installMode(ctx({ userAgent: ANDROID_WEBVIEW }))).toBeNull();
    // A Mac without touch screen is not an iPad.
    expect(
      installMode(ctx({ userAgent: IPAD_DESKTOP_MODE, maxTouchPoints: 0, canPrompt: false })),
    ).toBeNull();
  });

  it('never interrupts a payment', () => {
    expect(installMode(ctx({ pathname: '/pay/return' }))).toBeNull();
  });

  it('comes back only 7 days after "Later"', () => {
    expect(installMode(ctx({ dismissedAt: NOW - 1_000 }))).toBeNull();
    expect(installMode(ctx({ dismissedAt: NOW - INSTALL_SNOOZE_MS + 1 }))).toBeNull();
    expect(installMode(ctx({ dismissedAt: NOW - INSTALL_SNOOZE_MS }))).toBe('native');
  });
});

describe('parseDismissedAt', () => {
  it('reads a stored timestamp and ignores anything else', () => {
    expect(parseDismissedAt(String(NOW))).toBe(NOW);
    for (const raw of [null, '', 'abc', '-5', '0', 'Infinity'])
      expect(parseDismissedAt(raw)).toBeNull();
  });
});
