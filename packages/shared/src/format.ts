import { xaf } from './money.ts';
import { DISPLAY_TIME_ZONE } from './plans.ts';

export const LOCALES = ['fr', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'fr'; // O-10

const NBSP = ' ';

/**
 * §11: amounts are shown as "2 000 FCFA" in both languages (grouping by non-breaking spaces,
 * which is the usage in Cameroon). Integer XAF only (INV-10).
 */
export function formatXaf(amount: number, _locale: Locale = DEFAULT_LOCALE): string {
  const digits = String(xaf(amount));
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  return `${grouped}${NBSP}FCFA`;
}

const INTL_LOCALE: Record<Locale, string> = { fr: 'fr-FR', en: 'en-GB' };

const kickoffFormatters = new Map<Locale, Intl.DateTimeFormat>();

/** T-17 / ADR-07: dates are stored in UTC and always displayed in Africa/Douala. */
export function formatKickoff(iso: string | Date, locale: Locale = DEFAULT_LOCALE): string {
  let formatter = kickoffFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(INTL_LOCALE[locale], {
      timeZone: DISPLAY_TIME_ZONE,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    kickoffFormatters.set(locale, formatter);
  }
  return formatter.format(typeof iso === 'string' ? new Date(iso) : iso);
}

/** Total odds of a ticket = product of the legs' odds (§7.5). Odds are not money. */
export function totalOdds(odds: readonly number[]): number {
  return odds.reduce((product, value) => product * value, 1);
}

export function formatOdds(value: number, locale: Locale = DEFAULT_LOCALE): string {
  return new Intl.NumberFormat(INTL_LOCALE[locale], {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

/**
 * Admin date inputs (<input type="datetime-local">) are typed in Douala time (ADR-07). Africa/Douala
 * is UTC+1 all year (no daylight saving), so the conversion is a fixed offset.
 */
const DOUALA_OFFSET = '+01:00';
const LOCAL_INPUT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

export function doualaInputToIso(value: string): string | null {
  if (!LOCAL_INPUT.test(value)) return null;
  const date = new Date(`${value}:00${DOUALA_OFFSET}`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const inputFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: DISPLAY_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function isoToDoualaInput(iso: string): string {
  const parts = Object.fromEntries(
    inputFormatter.formatToParts(new Date(iso)).map((p) => [p.type, p.value]),
  );
  return `${parts['year'] ?? ''}-${parts['month'] ?? ''}-${parts['day'] ?? ''}T${parts['hour'] ?? ''}:${parts['minute'] ?? ''}`;
}
