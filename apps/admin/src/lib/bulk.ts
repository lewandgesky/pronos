import { doualaInputToIso, legInputSchema, marketSchema, type TipInput } from '@pronostics/shared';

/**
 * Bulk entry (§8.3 "saisie en lot"): one single-match tip per line,
 * `section;competition;home;away;YYYY-MM-DD HH:mm;market;pick;odds`, kickoff in Douala time.
 * Lines starting with # and empty lines are ignored. Sport is deduced from the section slug.
 */
export interface BulkError {
  line: number;
  code:
    'bulk.columns' | 'bulk.date' | 'bulk.market' | 'bulk.odds' | 'bulk.invalid' | 'bulk.tooMany';
}

export const BULK_MAX = 50;

export function parseBulk(text: string): { tips: TipInput[]; errors: BulkError[] } {
  const tips: TipInput[] = [];
  const errors: BulkError[] = [];

  text.split(/\r?\n/).forEach((raw, index) => {
    const line = index + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    if (tips.length >= BULK_MAX) {
      errors.push({ line, code: 'bulk.tooMany' });
      return;
    }
    const cols = trimmed.split(';').map((c) => c.trim());
    if (cols.length !== 8) {
      errors.push({ line, code: 'bulk.columns' });
      return;
    }
    const [
      section = '',
      competition = '',
      home = '',
      away = '',
      when = '',
      market = '',
      pick = '',
      odds = '',
    ] = cols;
    const kickoffAt = doualaInputToIso(when.replace(' ', 'T'));
    if (!kickoffAt) {
      errors.push({ line, code: 'bulk.date' });
      return;
    }
    const parsedMarket = marketSchema.safeParse(market.toLowerCase());
    if (!parsedMarket.success) {
      errors.push({ line, code: 'bulk.market' });
      return;
    }
    const oddsValue = Number(odds.replace(',', '.'));
    if (!Number.isFinite(oddsValue) || oddsValue <= 1) {
      errors.push({ line, code: 'bulk.odds' });
      return;
    }
    const leg = legInputSchema.safeParse({
      sport: section.includes('basketball') ? 'basketball' : 'football',
      competition,
      home,
      away,
      kickoffAt,
      market: parsedMarket.data,
      pick,
      odds: oddsValue,
    });
    if (!leg.success) {
      errors.push({ line, code: 'bulk.invalid' });
      return;
    }
    tips.push({ section, confidence: null, analysis: null, legs: [leg.data] });
  });

  return { tips: errors.length ? [] : tips, errors };
}
