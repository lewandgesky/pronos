import type { SupabaseClient } from '@supabase/supabase-js';
import {
  marketSchema,
  planCodeSchema,
  resultStatusSchema,
  trackRecordSchema,
  type TrackRecord,
} from '@pronostics/shared';
import { z } from 'zod';
import type { ContentRepository, PlanRow, SectionRow, TipRow } from './types.ts';

/**
 * Supabase-backed content, server only (service_role, ADR-02). Every response is parsed with zod
 * before use (ADR-13): an unexpected shape fails loudly instead of reaching the client.
 */
const numeric = z.union([z.number(), z.string()]).transform((v) => Number(v));

const sectionSchema = z
  .object({
    slug: z.string(),
    tier: z.enum(['free', 'vip']),
    kind: z.enum(['tips', 'page']),
    title: z.object({ fr: z.string(), en: z.string() }),
    icon: z.string(),
    sort_order: z.number().int(),
    min_total_odds: numeric.nullable(),
    active: z.boolean(),
  })
  .transform((r): SectionRow => ({
    slug: r.slug,
    tier: r.tier,
    kind: r.kind,
    title: r.title,
    icon: r.icon,
    sortOrder: r.sort_order,
    minTotalOdds: r.min_total_odds,
    active: r.active,
  }));

const tipSchema = z
  .object({
    id: z.string(),
    section_slug: z.string(),
    published_at: z.string(),
    confidence: z.number().int().nullable(),
    analysis: z.string().nullable(),
    result: resultStatusSchema,
    tip_legs: z.array(
      z.object({
        position: z.number().int(),
        sport: z.enum(['football', 'basketball']),
        competition: z.string(),
        home: z.string(),
        away: z.string(),
        kickoff_at: z.string(),
        market: marketSchema,
        pick: z.string(),
        odds: numeric,
        result: resultStatusSchema,
        final_score: z.string().nullable(),
      }),
    ),
  })
  .transform((r): TipRow => ({
    id: r.id,
    sectionSlug: r.section_slug,
    publishedAt: new Date(r.published_at).toISOString(),
    confidence: r.confidence,
    analysis: r.analysis,
    result: r.result,
    legs: r.tip_legs.map((l) => ({
      position: l.position,
      sport: l.sport,
      competition: l.competition,
      home: l.home,
      away: l.away,
      kickoffAt: new Date(l.kickoff_at).toISOString(),
      market: l.market,
      pick: l.pick,
      odds: l.odds,
      result: l.result,
      finalScore: l.final_score,
    })),
  }));

const planSchema = z
  .object({
    code: planCodeSchema,
    price_xaf: z.number().int().positive(),
    duration_days: z.number().int().positive(),
  })
  .transform((r): PlanRow => ({
    code: r.code,
    priceXaf: r.price_xaf,
    durationDays: r.duration_days,
  }));

const SECTION_COLUMNS = 'slug, tier, kind, title, icon, sort_order, min_total_odds, active';

export class ContentQueryError extends Error {
  constructor(operation: string) {
    // Never include the database message: it may contain internals (§8).
    super(`Content query failed: ${operation}`);
    this.name = 'ContentQueryError';
  }
}

export class SupabaseContentRepository implements ContentRepository {
  readonly #db: SupabaseClient;

  constructor(db: SupabaseClient) {
    this.#db = db;
  }

  async listActiveSections(): Promise<SectionRow[]> {
    const { data, error } = await this.#db
      .from('sections')
      .select(SECTION_COLUMNS)
      .eq('active', true)
      .order('tier')
      .order('sort_order');
    if (error) throw new ContentQueryError('listActiveSections');
    return z.array(sectionSchema).parse(data);
  }

  async getActiveSection(slug: string): Promise<SectionRow | null> {
    const { data, error } = await this.#db
      .from('sections')
      .select(SECTION_COLUMNS)
      .eq('slug', slug)
      .eq('active', true)
      .maybeSingle();
    if (error) throw new ContentQueryError('getActiveSection');
    return data === null ? null : sectionSchema.parse(data);
  }

  async listPublishedTips(slug: string, limit: number): Promise<TipRow[]> {
    const { data, error } = await this.#db
      .from('tips')
      .select(
        'id, section_slug, published_at, confidence, analysis, result, ' +
          'tip_legs (position, sport, competition, home, away, kickoff_at, market, pick, odds, result, final_score)',
      )
      .eq('section_slug', slug)
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .limit(limit);
    if (error) throw new ContentQueryError('listPublishedTips');
    return z.array(tipSchema).parse(data);
  }

  async getContentVersion(): Promise<number> {
    const { data, error } = await this.#db
      .from('settings')
      .select('value')
      .eq('key', 'content_version')
      .single();
    if (error) throw new ContentQueryError('getContentVersion');
    return z.object({ value: z.number().int().nonnegative() }).parse(data).value;
  }

  async getTrackRecord(): Promise<TrackRecord> {
    const res = await this.#db.rpc('fn_track_record');
    if (res.error) throw new ContentQueryError('getTrackRecord');
    const raw = z
      .object({ recent: z.array(z.object({ publishedAt: z.string() }).loose()) })
      .loose()
      .parse(res.data as unknown);
    // Normalize Postgres timestamps (+00:00, microseconds) to ISO before the strict schema.
    return trackRecordSchema.parse({
      ...raw,
      recent: raw.recent.map((r) => ({ ...r, publishedAt: new Date(r.publishedAt).toISOString() })),
    });
  }

  async listActivePlans(): Promise<PlanRow[]> {
    const { data, error } = await this.#db
      .from('plans')
      .select('code, price_xaf, duration_days')
      .eq('active', true)
      .order('price_xaf');
    if (error) throw new ContentQueryError('listActivePlans');
    return z.array(planSchema).parse(data);
  }
}
