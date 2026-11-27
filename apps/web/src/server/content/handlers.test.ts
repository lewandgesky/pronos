import {
  apiErrorSchema,
  lockedResponseSchema,
  sectionsResponseSchema,
  tipsResponseSchema,
  successRate,
  trackRecordSchema,
} from '@pronostics/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { handleSectionsRequest, handleTipsRequest, handleTrackRecordRequest } from './handlers.ts';
import { loadDevFixture, MemoryContentRepository } from './memory-repository.ts';
import type { ContentRepository } from './types.ts';

const CANARY = 'CANARY_VIP_7f3a';
let repo: MemoryContentRepository;

beforeAll(() => {
  repo = new MemoryContentRepository(loadDevFixture());
});

function tipsUrl(section: string): URL {
  return new URL(`http://localhost/api/tips?section=${encodeURIComponent(section)}`);
}

describe('GET /api/sections (§8.1)', () => {
  it('returns active sections only, with localized titles, matching the output schema', async () => {
    const res = await handleSectionsRequest(repo, 'en');
    expect(res.status).toBe(200);
    const body = sectionsResponseSchema.parse(res.body);
    expect(body.sections.map((s) => s.slug)).not.toContain('vip-extra-1');
    expect(body.sections.find((s) => s.slug === 'favorite-tips')?.title).toBe('Favorite Tips');
    expect(body.sections).toHaveLength(17);
  });

  it('marks every VIP section as locked and every free section as unlocked (no sessions in M1)', async () => {
    const body = sectionsResponseSchema.parse((await handleSectionsRequest(repo, 'fr')).body);
    for (const section of body.sections) {
      expect(section.locked).toBe(section.tier === 'vip');
    }
  });

  it('is cacheable for 60 s', async () => {
    const res = await handleSectionsRequest(repo, 'fr');
    expect(res.headers['cache-control']).toContain('s-maxage=60');
  });
});

describe('GET /api/tips?section= (§8.1)', () => {
  it('serves published tips of a free section with total odds', async () => {
    const res = await handleTipsRequest(repo, tipsUrl('favorite-combo-tips'), 'fr');
    expect(res.status).toBe(200);
    const body = tipsResponseSchema.parse(res.body);
    expect(body.tips.length).toBeGreaterThan(0);
    const combo = body.tips[0];
    expect(combo?.legs.length).toBe(2);
    expect(combo?.totalOdds).toBeCloseTo(1.3 * 1.75, 6);
  });

  it('answers 402 { locked, plans } for a VIP section, with no content at all (INV-02)', async () => {
    const res = await handleTipsRequest(repo, tipsUrl('special-vip'), 'fr');
    expect(res.status).toBe(402);
    const body = lockedResponseSchema.strict().parse(res.body);
    expect(body.plans.map((p) => p.code)).toEqual(['weekly', 'monthly']);
    expect(JSON.stringify(res.body)).not.toContain(CANARY);
  });

  it('never even reads VIP tips from the repository', async () => {
    const spy: ContentRepository = {
      listActiveSections: () => repo.listActiveSections(),
      getActiveSection: (slug) => repo.getActiveSection(slug),
      listActivePlans: () => repo.listActivePlans(),
      getContentVersion: () => repo.getContentVersion(),
      getTrackRecord: () => repo.getTrackRecord(),
      listPublishedTips: (slug) => {
        throw new Error(`VIP tips read for ${slug}`);
      },
    };
    const res = await handleTipsRequest(spy, tipsUrl('odds-50-vip'), 'fr');
    expect(res.status).toBe(402);
  });

  it('marks the 402 as private and not storable (T-19 preparation)', async () => {
    const res = await handleTipsRequest(repo, tipsUrl('special-vip'), 'fr');
    expect(res.headers['cache-control']).toBe('private, no-store');
  });

  it.each([
    ['unknown section', 'does-not-exist', 404],
    ['inactive section', 'vip-extra-1', 404],
    ['static page', 'privacy-policy', 404],
    ['invalid slug', 'Bad Slug!', 400],
  ])('rejects %s', async (_label, slug, status) => {
    const res = await handleTipsRequest(repo, tipsUrl(slug), 'fr');
    expect(res.status).toBe(status);
    expect(apiErrorSchema.strict().safeParse(res.body).success).toBe(true);
  });

  it('rejects a missing section parameter', async () => {
    const res = await handleTipsRequest(repo, new URL('http://localhost/api/tips'), 'fr');
    expect(res.status).toBe(400);
  });
});

describe('tips cache key (M2: invalidation by content_version)', () => {
  it('changes when content_version changes, so a publication is visible at once', async () => {
    const { tipsCacheKey } = await import('./cache-key.ts');
    expect(tipsCacheKey('football-tips', 50, 3)).not.toEqual(tipsCacheKey('football-tips', 50, 4));
    expect(tipsCacheKey('football-tips', 50, 3)).toEqual(tipsCacheKey('football-tips', 50, 3));
  });
});

describe('VIP access (M4, INV-15, T-04, T-19)', () => {
  const vip = { hasVipAccess: true, status: 'ok' as const, watermark: 'ABCD2345' };

  it('serves VIP tips to an active session, with the watermark, never cacheable', async () => {
    const res = await handleTipsRequest(repo, tipsUrl('special-vip'), 'fr', vip);
    expect(res.status).toBe(200);
    const body = tipsResponseSchema.parse(res.body);
    expect(body.wm).toBe('ABCD2345');
    expect(body.tips.length).toBeGreaterThan(0);
    expect(res.headers['cache-control']).toBe('private, no-store');
  });

  it.each([
    ['no cookie', { hasVipAccess: false, status: 'anonymous' as const }, 402],
    ['expired beyond grace', { hasVipAccess: false, status: 'expired' as const }, 402],
    ['revoked session', { hasVipAccess: false, status: 'revoked' as const }, 401],
    ['unknown session', { hasVipAccess: false, status: 'unknown' as const }, 401],
    ['forged token', { hasVipAccess: false, status: 'invalid' as const }, 401],
    ['banned subscriber', { hasVipAccess: false, status: 'banned' as const }, 403],
  ])('T-04: %s -> %i, without any content', async (_label, viewer, status) => {
    const res = await handleTipsRequest(repo, tipsUrl('special-vip'), 'fr', viewer);
    expect(res.status).toBe(status);
    expect(JSON.stringify(res.body)).not.toContain(CANARY);
    expect(res.headers['cache-control']).toBe('private, no-store');
  });

  it('does not add a watermark to free sections', async () => {
    const res = await handleTipsRequest(repo, tipsUrl('favorite-tips'), 'fr', vip);
    expect(tipsResponseSchema.parse(res.body).wm).toBeUndefined();
  });

  it('unlocks the VIP cards in GET /api/sections for an active session, uncacheable', async () => {
    const res = await handleSectionsRequest(repo, 'fr', vip);
    const body = sectionsResponseSchema.parse(res.body);
    expect(body.sections.every((s) => !s.locked)).toBe(true);
    expect(res.headers['cache-control']).toBe('private, no-store');
  });
});

describe('GET /api/track-record (§8.1, M6)', () => {
  const NOW = Date.parse('2026-11-27T12:00:00Z');

  it('rates won / (won + lost) per period, void and pending excluded, cached 5 minutes', async () => {
    const res = await handleTrackRecordRequest(
      new MemoryContentRepository(loadDevFixture(), () => NOW),
    );
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, s-maxage=300, stale-while-revalidate=600');
    const body = trackRecordSchema.parse(res.body);
    // Fixture: won 30 h, won 54 h, lost 78 h, void 100 h, won 240 h ago.
    expect(body.d7).toEqual({ settled: 3, won: 2, rate: 66.7 });
    expect(body.d30).toEqual({ settled: 4, won: 3, rate: 75 });
    expect(body.recent.map((r) => r.result)).toEqual(['won', 'won', 'lost', 'void', 'won']);
  });

  it('INV-02: exposes no team, pick, analysis nor canary', async () => {
    const res = await handleTrackRecordRequest(repo);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(CANARY);
    expect(text).not.toMatch(/Demo United|Home win|analysis|pick/);
  });

  it('a rate is null while nothing is settled', () => {
    expect(successRate(0, 0)).toBeNull();
    expect(successRate(2, 3)).toBe(66.7);
  });
});
