import type { Market, PlanCode, ResultStatus, TrackRecord } from '@pronostics/shared';

/** Rows as the BFF sees them, already validated at the database boundary (ADR-13). */
export interface SectionRow {
  slug: string;
  tier: 'free' | 'vip';
  kind: 'tips' | 'page';
  title: { fr: string; en: string };
  icon: string;
  sortOrder: number;
  minTotalOdds: number | null;
  active: boolean;
}

export interface TipLegRow {
  position: number;
  sport: 'football' | 'basketball';
  competition: string;
  home: string;
  away: string;
  kickoffAt: string;
  market: Market;
  pick: string;
  odds: number;
  result: ResultStatus;
  finalScore: string | null;
}

export interface TipRow {
  id: string;
  sectionSlug: string;
  publishedAt: string;
  confidence: number | null;
  analysis: string | null;
  result: ResultStatus;
  legs: TipLegRow[];
}

export interface PlanRow {
  code: PlanCode;
  priceXaf: number;
  durationDays: number;
}

/**
 * Read-only access to public content. Two implementations: Supabase (every real environment)
 * and in-memory (local development without Docker, unit tests).
 */
export interface ContentRepository {
  listActiveSections(): Promise<SectionRow[]>;
  getActiveSection(slug: string): Promise<SectionRow | null>;
  /** Published tips of one section, newest first. Callers must check access first (INV-02). */
  listPublishedTips(slug: string, limit: number): Promise<TipRow[]>;
  listActivePlans(): Promise<PlanRow[]>;
  /** settings.content_version: bumped by every publication or cancellation (§6.8, M2). */
  getContentVersion(): Promise<number>;
  /** fn_track_record (M6): rates and recent results, computed by the database. */
  getTrackRecord(): Promise<TrackRecord>;
}
