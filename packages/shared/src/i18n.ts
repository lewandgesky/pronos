import { DEFAULT_LOCALE, LOCALES, type Locale } from './format.ts';

/**
 * Minimal in-house i18n engine (ADR-10, decision M1), shared by the web and admin apps: JSON
 * message files, `{name}` placeholders, Intl for numbers and dates.
 */
export type Vars = Record<string, string | number>;
export type TranslateFn<K extends string> = (key: K, vars?: Vars) => string;

export function createTranslator<K extends string>(messages: Record<K, string>): TranslateFn<K> {
  return (key, vars) => {
    const template = messages[key];
    if (!vars) return template;
    return template.replace(/\{(\w+)\}/g, (match, name: string) =>
      name in vars ? String(vars[name]) : match,
    );
  };
}

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/** Picks the best supported locale from an Accept-Language header (§11: browser detection). */
export function pickLocale(acceptLanguage: string | null | undefined): Locale {
  if (!acceptLanguage) return DEFAULT_LOCALE;
  const ranked = acceptLanguage
    .split(',')
    .map((part) => {
      const [tag = '', ...params] = part.trim().split(';');
      const q = params.find((p) => p.trim().startsWith('q='));
      return { lang: tag.toLowerCase().split('-')[0] ?? '', q: q ? Number(q.trim().slice(2)) : 1 };
    })
    .filter((entry) => entry.lang && !Number.isNaN(entry.q))
    .sort((a, b) => b.q - a.q);
  for (const { lang } of ranked) {
    if (isLocale(lang)) return lang;
  }
  return DEFAULT_LOCALE;
}

export const LOCALE_COOKIE = 'locale';
