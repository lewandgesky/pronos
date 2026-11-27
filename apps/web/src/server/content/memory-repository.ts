import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  marketSchema,
  planCodeSchema,
  resultStatusSchema,
  successRate,
  totalOdds,
  type TrackRecord,
} from '@pronostics/shared';
import { z } from 'zod';
import type { ContentRepository, PlanRow, SectionRow, TipRow } from './types.ts';

/**
 * In-memory content for local development without Docker and for unit tests. The data lives in
 * `apps/web/dev-fixtures/content.json`, read at runtime: it is never compiled into the build, so
 * the VIP canary it contains cannot leak into build artifacts (T-05). Forbidden in deployed
 * environments by the env schema.
 */
const fixtureSchema = z.object({
  sections: z.array(
    z.object({
      slug: z.string(),
      tier: z.enum(['free', 'vip']),
      kind: z.enum(['tips', 'page']),
      title: z.object({ fr: z.string(), en: z.string() }),
      icon: z.string(),
      sortOrder: z.number().int(),
      minTotalOdds: z.number().nullable(),
      active: z.boolean(),
    }),
  ),
  plans: z.array(
    z.object({
      code: planCodeSchema,
      priceXaf: z.number().int().positive(),
      durationDays: z.number().int().positive(),
    }),
  ),
  tips: z.array(
    z.object({
      id: z.uuid(),
      sectionSlug: z.string(),
      publishedHoursAgo: z.number(),
      confidence: z.number().int().nullable(),
      analysis: z.string().nullable(),
      result: resultStatusSchema,
      legs: z.array(
        z.object({
          position: z.number().int(),
          sport: z.enum(['football', 'basketball']),
          competition: z.string(),
          home: z.string(),
          away: z.string(),
          kickoffInHours: z.number(),
          market: marketSchema,
          pick: z.string(),
          odds: z.number(),
          result: resultStatusSchema,
          finalScore: z.string().nullable(),
        }),
      ),
    }),
  ),
});
type Fixture = z.infer<typeof fixtureSchema>;

/** Works from apps/web (Next.js) and from the repository root (Vitest). */
export function defaultFixturePath(): string {
  const local = join(process.cwd(), 'dev-fixtures', 'content.json');
  return existsSync(local)
    ? local
    : join(process.cwd(), 'apps', 'web', 'dev-fixtures', 'content.json');
}

export function loadDevFixture(path = defaultFixturePath()): Fixture {
  return fixtureSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

const HOUR = 3_600_000;

export class MemoryContentRepository implements ContentRepository {
  readonly #fixture: Fixture;
  readonly #now: () => number;

  constructor(fixture: Fixture, now: () => number = Date.now) {
    this.#fixture = fixture;
    this.#now = now;
  }

  listActiveSections(): Promise<SectionRow[]> {
    const rows = this.#fixture.sections
      .filter((s) => s.active)
      .sort((a, b) => a.tier.localeCompare(b.tier) || a.sortOrder - b.sortOrder);
    return Promise.resolve(rows);
  }

  getActiveSection(slug: string): Promise<SectionRow | null> {
    return Promise.resolve(this.#fixture.sections.find((s) => s.slug === slug && s.active) ?? null);
  }

  listPublishedTips(slug: string, limit: number): Promise<TipRow[]> {
    const now = this.#now();
    const rows = this.#fixture.tips
      .filter((t) => t.sectionSlug === slug)
      .sort((a, b) => a.publishedHoursAgo - b.publishedHoursAgo)
      .slice(0, limit)
      .map((t) => ({
        id: t.id,
        sectionSlug: t.sectionSlug,
        publishedAt: new Date(now - t.publishedHoursAgo * HOUR).toISOString(),
        confidence: t.confidence,
        analysis: t.analysis,
        result: t.result,
        legs: t.legs.map((l) => ({
          position: l.position,
          sport: l.sport,
          competition: l.competition,
          home: l.home,
          away: l.away,
          kickoffAt: new Date(now + l.kickoffInHours * HOUR).toISOString(),
          market: l.market,
          pick: l.pick,
          odds: l.odds,
          result: l.result,
          finalScore: l.finalScore,
        })),
      }));
    return Promise.resolve(rows);
  }

  getContentVersion(): Promise<number> {
    return Promise.resolve(0);
  }

  /** Demo stand-in for fn_track_record (same rules; the database is the reference). */
  getTrackRecord(): Promise<TrackRecord> {
    const now = this.#now();
    const settled = this.#fixture.tips
      .filter((t) => t.result !== 'pending')
      .map((t) => ({ ...t, publishedAt: now - t.publishedHoursAgo * HOUR }))
      .sort((a, b) => b.publishedAt - a.publishedAt);
    const period = (days: number | null) => {
      const rows = settled.filter(
        (t) =>
          (t.result === 'won' || t.result === 'lost') &&
          (days === null || t.publishedAt >= now - days * 24 * HOUR),
      );
      const won = rows.filter((t) => t.result === 'won').length;
      return { settled: rows.length, won, rate: successRate(won, rows.length) };
    };
    return Promise.resolve({
      d7: period(7),
      d30: period(30),
      all: period(null),
      recent: settled.slice(0, 20).map((t) => ({
        publishedAt: new Date(t.publishedAt).toISOString(),
        section: t.sectionSlug,
        result: t.result === 'won' || t.result === 'lost' ? t.result : 'void',
        legs: t.legs.length,
        totalOdds: totalOdds(t.legs.map((l) => l.odds)),
      })),
    });
  }

  listActivePlans(): Promise<PlanRow[]> {
    return Promise.resolve([...this.#fixture.plans].sort((a, b) => a.priceXaf - b.priceXaf));
  }
}
