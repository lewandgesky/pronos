import { createTranslator, type Locale, type TranslateFn } from '@pronostics/shared';
import { TIP_MESSAGES, type TipMessageKey } from '@pronostics/ui';
import en from '../../messages/en.json' with { type: 'json' };
import fr from '../../messages/fr.json' with { type: 'json' };

export { isLocale, LOCALE_COOKIE, pickLocale } from '@pronostics/shared';

/**
 * Web app messages = app messages + the tip card messages shared with the admin preview
 * (packages/ui). French is the reference: every key must exist in English too (checked by the
 * type below and by messages.test.ts).
 */
export type MessageKey = keyof typeof fr | TipMessageKey;
export type Messages = Record<MessageKey, string>;
export type Translate = TranslateFn<MessageKey>;

const MESSAGES: Record<Locale, Messages> = {
  fr: { ...TIP_MESSAGES.fr, ...fr },
  en: { ...TIP_MESSAGES.en, ...en },
};

export function translator(locale: Locale): Translate {
  return createTranslator(MESSAGES[locale]);
}

/** Full message table of a locale, for client components (they build their own translator). */
export function messagesFor(locale: Locale): Messages {
  return MESSAGES[locale];
}
