import {
  isTikTokInAppBrowser,
  openInBrowserHref,
  parseReferralCode,
  REFERRAL_COOKIE,
} from '@pronostics/shared';
import { cookies, headers } from 'next/headers';
import type { Translate } from '../i18n/messages.ts';

/**
 * M5: inside the TikTok in-app browser, payments and the session cookie are fragile (the webview
 * forgets cookies, Mobile Money apps open outside). This banner offers to reopen the app in the
 * phone's browser, keeping /c/CODE so the attribution survives. Server component, no JS shipped.
 */
export async function OpenInBrowserBanner({ t }: { t: Translate }) {
  const h = await headers();
  const userAgent = h.get('user-agent');
  if (!isTikTokInAppBrowser(userAgent)) return null;

  const host = h.get('x-forwarded-host') ?? h.get('host');
  if (!host) return null;
  const code = parseReferralCode((await cookies()).get(REFERRAL_COOKIE)?.value);
  const url = `https://${host}${code ? `/c/${code}` : '/'}`;
  const isAndroid = /android/i.test(userAgent ?? '');

  return (
    <aside className="inapp-banner" role="note" aria-label={t('inapp.title')}>
      <p className="inapp-banner__text">{t('inapp.body')}</p>
      <a className="inapp-banner__cta" href={openInBrowserHref(url, userAgent)} rel="noopener">
        {t('inapp.cta')}
      </a>
      {isAndroid ? null : <p className="inapp-banner__hint">{t('inapp.ios')}</p>}
    </aside>
  );
}
