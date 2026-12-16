import {
  createTranslator,
  isLocale,
  LOCALE_COOKIE,
  pickLocale,
  REFERRAL_ERROR_CODES,
  NOTIFICATION_ERROR_CODES,
  SECTION_ERROR_CODES,
  SETTLE_ERROR_CODES,
  TIP_ERROR_CODES,
  type Locale,
  type TranslateFn,
} from '@pronostics/shared';
import { TIP_MESSAGES, type TipMessageKey } from '@pronostics/ui';
import en from '../../messages/en.json' with { type: 'json' };
import fr from '../../messages/fr.json' with { type: 'json' };

export { isLocale, LOCALE_COOKIE, pickLocale };

/** Admin messages + tip card messages (preview identical to the subscriber view). */
export type MessageKey = keyof typeof fr | TipMessageKey;
export type Messages = Record<MessageKey, string>;
export type Translate = TranslateFn<MessageKey>;

export const ADMIN_MESSAGES: Record<Locale, Messages> = {
  fr: { ...TIP_MESSAGES.fr, ...fr },
  en: { ...TIP_MESSAGES.en, ...en },
};

export function translator(locale: Locale): Translate {
  return createTranslator(ADMIN_MESSAGES[locale]);
}

const GUARD_CODES = [
  'unauthenticated',
  'session_expired',
  'mfa_required',
  'forbidden',
  'invalid_request',
  'internal_error',
  'not_implemented',
] as const;
export const ERROR_CODES: readonly string[] = [
  ...GUARD_CODES,
  ...TIP_ERROR_CODES,
  ...REFERRAL_ERROR_CODES,
  ...SETTLE_ERROR_CODES,
  ...NOTIFICATION_ERROR_CODES,
  ...SECTION_ERROR_CODES,
];

/** Error code from the API -> translated message key (unknown codes fall back to a generic one). */
export function errorKey(code: string): MessageKey {
  return (ERROR_CODES.includes(code) ? `error.${code}` : 'error.internal_error') as MessageKey;
}
