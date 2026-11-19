import type { Locale } from '@pronostics/shared';
import { cookies, headers } from 'next/headers';
import { isLocale, LOCALE_COOKIE, pickLocale, translator, type Translate } from './messages.ts';

/** Locale of the current request: explicit choice (cookie), then browser language, then French. */
export async function getLocale(): Promise<Locale> {
  const chosen = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(chosen)) return chosen;
  return pickLocale((await headers()).get('accept-language'));
}

export async function getTranslator(): Promise<{ locale: Locale; t: Translate }> {
  const locale = await getLocale();
  return { locale, t: translator(locale) };
}
