import { z } from 'zod';

/**
 * §8.1 GET /api/track-record (M6). Rates are computed by the database (fn_track_record), never
 * typed in: won / (won + lost) in percent with one decimal, null while nothing is settled.
 * Recent results carry no team, pick or analysis (INV-02: past VIP content stays private).
 */
export const TRACK_RECORD_SLUG = 'track-record';

const periodSchema = z.object({
  settled: z.number().int().nonnegative(),
  won: z.number().int().nonnegative(),
  rate: z.number().min(0).max(100).nullable(),
});
export type TrackRecordPeriod = z.infer<typeof periodSchema>;

export const trackRecordResultSchema = z.enum(['won', 'lost', 'void']);

export const trackRecordSchema = z.object({
  d7: periodSchema,
  d30: periodSchema,
  all: periodSchema,
  recent: z.array(
    z.object({
      publishedAt: z.iso.datetime({ offset: true }),
      section: z.string(),
      result: trackRecordResultSchema,
      legs: z.number().int().positive(),
      totalOdds: z.number().positive(),
    }),
  ),
});
export type TrackRecord = z.infer<typeof trackRecordSchema>;

/** Same rule as the database, for the in-memory demo source only. */
export function successRate(won: number, settled: number): number | null {
  return settled === 0 ? null : Math.round((1000 * won) / settled) / 10;
}
