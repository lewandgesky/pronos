import { describe, expect, it } from 'vitest';
import { isTikTokInAppBrowser, openInBrowserHref, parseReferralCode } from './referral.ts';

describe('parseReferralCode', () => {
  it('normalizes a well-formed code to upper case', () => {
    expect(parseReferralCode(' crea25 ')).toBe('CREA25');
  });
  it.each(['', 'ab', 'A'.repeat(21), 'CODE-1', 'CODE 1', "X';--", null, undefined])(
    'rejects %j',
    (raw) => {
      expect(parseReferralCode(raw)).toBeNull();
    },
  );
});

describe('isTikTokInAppBrowser', () => {
  it('detects the TikTok webview markers', () => {
    expect(
      isTikTokInAppBrowser(
        'Mozilla/5.0 (Linux; Android 13; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36 trill_330004 BytedanceWebview/d8a21c6',
      ),
    ).toBe(true);
    expect(
      isTikTokInAppBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_33.1.0 JsSdk/2.0',
      ),
    ).toBe(true);
  });
  it('ignores regular browsers', () => {
    expect(
      isTikTokInAppBrowser(
        'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36',
      ),
    ).toBe(false);
    expect(isTikTokInAppBrowser(null)).toBe(false);
  });
});

describe('openInBrowserHref', () => {
  it('builds an Android intent URL that keeps /c/CODE', () => {
    const href = openInBrowserHref('https://app.example/c/CREA25', 'Linux; Android 13');
    expect(href.startsWith('intent://app.example/c/CREA25#Intent;scheme=https;')).toBe(true);
    expect(href).toContain(encodeURIComponent('https://app.example/c/CREA25'));
  });
  it('returns the https link elsewhere', () => {
    expect(openInBrowserHref('https://app.example/c/CREA25', 'iPhone')).toBe(
      'https://app.example/c/CREA25',
    );
  });
});
