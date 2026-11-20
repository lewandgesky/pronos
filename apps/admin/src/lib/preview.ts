import { totalOdds, type ResultStatus, type TipDto, type TipInput } from '@pronostics/shared';

/**
 * Builds the TipDto the subscriber app would render, from an admin tip or form state, so the
 * preview uses the very same TipCard (packages/ui). Purely presentational.
 */
const PREVIEW_ID = '00000000-0000-4000-8000-000000000000';

export function toPreview(
  tip: Pick<TipInput, 'confidence' | 'analysis' | 'legs'> & { id?: string; result?: ResultStatus },
  publishedAt: string = new Date().toISOString(),
): TipDto | null {
  const legs = tip.legs.filter((l) => l.odds > 1 && !Number.isNaN(Date.parse(l.kickoffAt)));
  if (legs.length === 0) return null;
  return {
    id: tip.id ?? PREVIEW_ID,
    publishedAt,
    confidence: tip.confidence,
    analysis: tip.analysis?.trim() ? tip.analysis : null,
    result: tip.result ?? 'pending',
    totalOdds: totalOdds(legs.map((l) => l.odds)),
    legs: legs.map((l) => ({
      sport: l.sport,
      competition: l.competition,
      home: l.home,
      away: l.away,
      kickoffAt: l.kickoffAt,
      market: l.market,
      pick: l.pick,
      odds: l.odds,
      result: 'pending',
      finalScore: null,
    })),
  };
}
