import {
  totalOdds,
  type Locale,
  type PlanDto,
  type SectionDto,
  type TipDto,
} from '@pronostics/shared';
import type { ContentRepository, SectionRow, TipRow } from './types.ts';

export const TIPS_PAGE_SIZE = 50;

/**
 * Who is asking (M4). Resolved from the session cookie AND the database on every request
 * (INV-15, server/session/access.ts); `status` drives the T-04 answers for locked sections.
 */
export interface Viewer {
  hasVipAccess: boolean;
  status?: 'anonymous' | 'invalid' | 'ok' | 'revoked' | 'banned' | 'expired' | 'unknown';
  watermark?: string;
}
export const ANONYMOUS: Viewer = { hasVipAccess: false };

export function toSectionDto(row: SectionRow, locale: Locale, viewer: Viewer): SectionDto {
  return {
    slug: row.slug,
    tier: row.tier,
    kind: row.kind,
    title: row.title[locale],
    icon: row.icon,
    locked: row.tier === 'vip' && !viewer.hasVipAccess,
  };
}

export function toTipDto(row: TipRow): TipDto {
  const legs = [...row.legs].sort((a, b) => a.position - b.position);
  return {
    id: row.id,
    publishedAt: row.publishedAt,
    confidence: row.confidence,
    analysis: row.analysis,
    result: row.result,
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
      result: l.result,
      finalScore: l.finalScore,
    })),
  };
}

export async function listSections(
  repo: ContentRepository,
  locale: Locale,
  viewer: Viewer = ANONYMOUS,
): Promise<SectionDto[]> {
  const rows = await repo.listActiveSections();
  return rows.map((row) => toSectionDto(row, locale, viewer));
}

export async function listPlans(repo: ContentRepository): Promise<PlanDto[]> {
  const rows = await repo.listActivePlans();
  return rows.map((p) => ({ code: p.code, priceXaf: p.priceXaf, durationDays: p.durationDays }));
}

export type SectionContent =
  | { kind: 'not_found' }
  | { kind: 'page'; section: SectionDto }
  | { kind: 'locked'; section: SectionDto; plans: PlanDto[] }
  | { kind: 'tips'; section: SectionDto; tips: TipDto[] };

/**
 * The single access decision for section content. A VIP section without access never touches
 * the tips table (INV-02): the caller only gets the plans to show the paywall.
 */
export async function getSectionContent(
  repo: ContentRepository,
  slug: string,
  locale: Locale,
  viewer: Viewer = ANONYMOUS,
): Promise<SectionContent> {
  const row = await repo.getActiveSection(slug);
  if (!row) return { kind: 'not_found' };
  const section = toSectionDto(row, locale, viewer);
  if (row.kind === 'page') return { kind: 'page', section };
  if (section.locked) return { kind: 'locked', section, plans: await listPlans(repo) };
  const tips = await repo.listPublishedTips(slug, TIPS_PAGE_SIZE);
  return { kind: 'tips', section, tips: tips.map(toTipDto) };
}
