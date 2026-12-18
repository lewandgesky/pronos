import { describe, expect, it } from 'vitest';
import {
  INSTALL_MAX_DAYS,
  installMode,
  localDay,
  parseShown,
  recordShown,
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

const TODAY = '2026-12-18';

function ctx(overrides: Partial<InstallContext> = {}): InstallContext {
  return {
    userAgent: ANDROID_CHROME,
    maxTouchPoints: 5,
    standalone: false,
    pathname: '/',
    canPrompt: true,
    shown: null,
    today: TODAY,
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

  it('comes back once a day, on 4 days, then stops', () => {
    let shown: InstallContext['shown'] = null;
    const days = ['2026-12-18', '2026-12-19', '2026-12-25', '2027-01-02', '2027-01-03'];
    const results = days.map((today) => {
      const mode = installMode(ctx({ shown, today }));
      if (mode) shown = recordShown(shown, today);
      expect(installMode(ctx({ shown, today }))).toBeNull(); // not twice the same day
      return mode;
    });
    expect(results).toEqual(['native', 'native', 'native', 'native', null]);
    expect(shown).toEqual({ days: INSTALL_MAX_DAYS, lastDay: '2027-01-02' });
  });
});

describe('stored days', () => {
  it('reads a stored value and ignores anything else', () => {
    expect(parseShown('2:2026-12-18')).toEqual({ days: 2, lastDay: TODAY });
    for (const raw of [null, '', 'abc', '2', '2:', '1800000000000'])
      expect(parseShown(raw)).toBeNull();
  });

  it('uses the calendar day of the device', () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});
